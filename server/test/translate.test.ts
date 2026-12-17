// The Arabic part of the case report, against local mock services (no real LLM, no Python needed): fixed wording comes from
// the dictionary, typed text is masked before it is translated, whistleblower text is never sent, and a translation that
// loses a masked value or a number is not used.
import express from 'express'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import JSZip from 'jszip'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { CASE_STATUSES, CHECKLIST_TEMPLATES, DROPDOWNS, POST_TASK_TYPES, RISK_CATEGORIES } from '../../shared/src/index.js'
import { all, closeDb, exec, get, setClock } from '../src/db.js'
import { resetDb, seedConfig, seedCustomers, seedUsers } from '../src/seed.js'
import * as C from '../src/services/cases.js'
import { REPORT_TEAMS } from '../src/services/caseReport.js'
import { getUser } from '../src/services/common.js'
import { buildCaseReports } from '../src/services/report.js'
import { arabicValue } from '../src/services/reportArabic.js'
import { isTranslatable, longNumbers, translationProblem } from '../src/services/translate.js'
import { DEFAULT_ROUTING_RULES, evaluateRouting } from '../src/workflow/routing.js'
import { ACTION_AUDIT } from '../src/workflow/steps.js'

const U = (id: string) => getUser(id)!
const servers: Server[] = []
const listen = (app: express.Express) => new Promise<string>((res) => { const s = app.listen(0, () => res(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)); servers.push(s) })

let maskUp = true
let llm: 'good' | 'drops-number' | 'drops-token' | 'down' = 'good'
let sent: string[] = []
let customer: any

/** Mock masking: every string under "known" is a real value; it is replaced by a token wherever it appears in the texts. */
function mockMask(data: any) {
  const real = new Set<string>()
  const walk = (n: any): void => { if (typeof n === 'string' && n.trim().length >= 4) real.add(n); else if (n && typeof n === 'object') Object.values(n).forEach(walk) }
  walk(data.known)
  const mapping: Record<string, string> = {}
  const texts = { ...data.texts }
  for (const v of [...real].sort((a, b) => b.length - a.length)) {
    const token = `<PERSON_${Object.keys(mapping).length + 1}>`
    if (Object.values<string>(texts).some((t) => t.includes(v))) mapping[token] = v
    for (const k of Object.keys(texts)) texts[k] = texts[k].split(v).join(token)
  }
  return { masked: { known: {}, texts }, mapping, stats: {}, engine: 'mock' }
}

beforeAll(async () => {
  await resetDb(); await seedConfig(); await seedUsers(); await seedCustomers()
  customer = await get("SELECT * FROM customers WHERE entity = 'Retail' ORDER BY cif LIMIT 1")
  const mask = express(); mask.use(express.json())
  mask.post('/mask', (q, r) => (maskUp ? r.json(mockMask(q.body.data)) : r.status(503).end()))
  const api = express(); api.use(express.json())
  api.post('/v1/messages', (q, r) => {
    if (llm === 'down') return r.status(401).json({ type: 'error', error: { type: 'authentication_error', message: 'bad key' } })
    const prompt = q.body.messages[0].content as string
    sent.push(prompt)
    const texts = JSON.parse(prompt.split('<texts>\n')[1].split('\n</texts>')[0]) as Record<string, string>
    const keep = (t: string) => (t.match(/<[A-Z_]+_\d+>|\d+(?:[.,:/-]\d+)*/g) ?? []).filter((x) => !(llm === 'drops-number' && /^\d/.test(x)) && !(llm === 'drops-token' && x.startsWith('<'))).join(' ')
    const translations = Object.entries(texts).map(([id, t]) => ({ id, arabic: `نص مترجم ${keep(t)}` }))
    r.json({ id: 'msg', type: 'message', role: 'assistant', model: q.body.model, stop_reason: 'end_turn', stop_sequence: null, stop_details: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify({ translations }) }] })
  })
  process.env.MASKING_URL = await listen(mask); process.env.ANTHROPIC_BASE_URL = await listen(api); process.env.ANTHROPIC_API_KEY = 'test-key'; process.env.AI_AGENT_DISABLED = ''
})
afterAll(async () => { process.env.AI_AGENT_DISABLED = '1'; servers.forEach((s) => s.close()); await closeDb() })
beforeEach(async () => { maskUp = true; llm = 'good'; sent = []; await exec('TRUNCATE report_translations, agent_runs') })

/** The English and the Arabic report files, as text with "|" between paragraphs and cells, plus the Arabic file's raw XML. */
async function parts(user: string, id: string) {
  const files = await buildCaseReports(await C.getCaseFull(U(user), id))
  const xmlOf = async (b: Buffer) => (await JSZip.loadAsync(b)).file('word/document.xml')!.async('string')
  const text = (xml: string) => xml.replace(/<\/w:p>/g, '|').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  const [en, ar] = await Promise.all([xmlOf(files.en), xmlOf(files.ar)])
  return { en: text(en), ar: text(ar), xml: ar }
}
async function newCase() {
  const id = await C.createCase(U('u-aisha'), { cif: customer.cif, description: `${customer.name} reported 3 transfers of AED 48,500 to a fake platform.` })
  await C.saveCase(U('u-aisha'), id, { fields: { complexity: 'L1', risk_l1: 'Investment Scam', risk_l2: 'Fake Investment', risk_title: 'Crypto platform' }, data: { sourceDetails: { reportingChannel: 'Branch', dateReported: '2026-11-01' }, recommendation: { category: 'Process', issue: 'Training gap', text: 'Hold funds faster.' } } as any })
  return id
}

describe('fixed wording', () => {
  it('has Arabic for every status, drop-down value, checklist item, workflow action and team', () => {
    const values = [...CASE_STATUSES, ...CHECKLIST_TEMPLATES, ...POST_TASK_TYPES, ...DROPDOWNS.recCategory, ...DROPDOWNS.recType, ...DROPDOWNS.recIssue, ...DROPDOWNS.recAction, ...DROPDOWNS.txnType,
      ...Object.entries(RISK_CATEGORIES).flatMap(([l1, l2]) => [l1, ...Object.entries(l2).flatMap(([k, titles]) => [k, ...titles])]), ...Object.values(ACTION_AUDIT), ...REPORT_TEAMS.map((t) => t.label)]
    expect(values.filter((v) => !arabicValue(v))).toEqual([])
  })
  it('translates the routing explanations with their amounts', () => {
    for (const [riskL1, amount] of [['Cyber Security', 1], ['Card Fraud', 1], ['Advance Fee Scam', 9500], ['Advance Fee Scam', 25000.5], ['Mule Account', 1]] as const) {
      const r = evaluateRouting({ riskL1, successfulAmountAed: amount }, DEFAULT_ROUTING_RULES, 10000)
      const ar = arabicValue(`[Routing ${r.rule.id}] ${r.explanation}`)
      expect(ar, r.explanation).toMatch(/^\[قاعدة الإحالة R\d\]/)
      if (riskL1 === 'Advance Fee Scam') expect(ar).toContain(`AED ${amount.toLocaleString('en-US')}`)
    }
  })
})

describe('bilingual report', () => {
  it('comes as an English file and an Arabic file laid out right to left; typed text is masked, translated and marked', async () => {
    const id = await newCase()
    const { en, ar, xml } = await parts('u-aisha', id)
    expect(en).toContain('Risk title|Crypto platform')
    expect(en).not.toMatch(/\p{Script=Arabic}/u)
    expect(ar).toContain('عنوان المخاطر|منصة عملات مشفرة') // dictionary
    expect(ar).toContain('قصور في التدريب')
    expect(ar).toContain('غير مُدخل') // "Not provided"
    expect(ar).toMatch(new RegExp(`نص مترجم ${customer.name} 3 48,500 \\*`)) // real name back, marked as machine translated
    expect(ar).toContain('ترجمة آلية')
    expect(xml).toContain('<w:bidiVisual/>'); expect(xml).toContain('<w:bidi/>'); expect(xml).toContain('<w:rtl/>')

    expect(sent).toHaveLength(1)
    expect(sent[0]).toContain('<PERSON_')
    for (const real of [customer.name, customer.cif, 'Aisha Rahman', customer.eid]) expect(sent[0]).not.toContain(real)
    expect(sent[0]).not.toContain('Crypto platform') // fixed wording is never sent
    expect((await get('SELECT status, output FROM agent_runs WHERE target_id = ?', id))).toEqual({ status: 'done', output: '2 of 2 text(s) translated to Arabic' })

    await parts('u-aisha', id)
    expect(sent).toHaveLength(1) // saved: the same text is not paid for twice
    await C.saveCase(U('u-aisha'), id, { data: { recommendation: { text: 'Hold funds much faster.' } } as any })
    await parts('u-aisha', id)
    expect(sent).toHaveLength(2)
    expect(sent[1]).not.toContain('reported 3 transfers') // only the changed text
  })

  it('a translation that loses a number or a masked value is not used: the original is shown', async () => {
    const id = await newCase()
    for (const bad of ['drops-number', 'drops-token'] as const) {
      llm = bad
      const { ar } = await parts('u-aisha', id)
      expect(ar).toContain('reported 3 transfers of AED 48,500')
      expect(ar).toContain('تظهر بعض النصوص بلغتها الأصلية')
      await exec('TRUNCATE report_translations')
    }
    expect((await all('SELECT DISTINCT status FROM agent_runs')).map((r) => r.status)).toEqual(['partial'])
  })

  it('the report is still produced when masking or Claude is down, and nothing is sent without masking', async () => {
    const id = await newCase()
    maskUp = false
    expect((await parts('u-aisha', id)).ar).toContain('reported 3 transfers of AED 48,500')
    expect(sent).toHaveLength(0)
    maskUp = true; llm = 'down'
    const { ar } = await parts('u-aisha', id)
    expect(ar).toContain('خلفية القضية') // the Arabic layout and labels do not depend on the AI
    expect(ar).toContain('reported 3 transfers of AED 48,500')
  })

  it('whistleblower text is never sent', async () => {
    const id = await C.createCase(U('u-priya'), { type: 'WHISTLEBLOWER', description: 'Hotline report about a teller' })
    await C.saveCase(U('u-priya'), id, { data: { whistleblower: { allegation: 'Photographs customer ID cards', channel: 'Hotline' } } as any })
    const { ar } = await parts('u-priya', id)
    expect(sent).toHaveLength(0)
    expect(ar).toContain('الادعاء|Photographs customer ID cards')
    expect(ar).toContain('ولا تُرسل إلى الترجمة الآلية')
  })

  it('the seed, which replays cases in the past, never calls the AI', async () => {
    const id = await newCase()
    setClock(new Date(Date.now() - 86400_000))
    try { await parts('u-aisha', id) } finally { setClock(null) }
    expect(sent).toHaveLength(0)
  })
})

describe('checks', () => {
  it('only text in Latin script is sent', () => {
    expect(['Customer called.', 'Société Générale: AED 5'].map(isTranslatable)).toEqual([true, true])
    expect(['اتصل العميل أحمد', 'Customer أحمد called', 'ग्राहक', '48,500', ''].map(isTranslatable)).toEqual([false, false, false, false, false])
  })
  it('phone and ID numbers typed in a text are masked too, and come back in the translation', async () => {
    expect(longNumbers('Call 050 123 4567 or +971501234567 on 2026-11-13 about AED 48,500 (3 times), ID 784-1984-8800101-3')).toEqual(['050 123 4567', '+971501234567', '784-1984-8800101-3'])
    const id = await C.createCase(U('u-aisha'), { cif: customer.cif, description: 'Caller used 0501234567.' })
    const { ar } = await parts('u-aisha', id)
    expect(sent[0]).not.toContain('0501234567')
    expect(ar).toContain('0501234567')
  })
  it('compares masked values and numbers', () => {
    expect(translationProblem('<PERSON_1> paid AED 48,500.', 'دفع <PERSON_1> مبلغ AED 48,500.')).toBeNull()
    expect(translationProblem('<PERSON_1> paid AED 48,500.', 'دفع <PERSON_2> مبلغ AED 48,500.')).toMatch(/masked value/)
    expect(translationProblem('Paid AED 48,500.', 'دفع مبلغ AED 45,800.')).toMatch(/number/)
    expect(translationProblem('Paid twice.', 'Paid twice.')).toBe('not Arabic')
  })
})
