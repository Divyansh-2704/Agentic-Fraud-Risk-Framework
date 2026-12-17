// Case report at every step: generate, send to chosen teams (drafted email, Word attachment, .eml), access rules, blanks, time zone.
import type { AddressInfo } from 'node:net'
import JSZip from 'jszip'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/routes.js'
import { closeDb, get, run } from '../src/db.js'
import { resetDb, seedConfig, seedCustomers, seedUsers } from '../src/seed.js'
import { buildEml } from '../src/services/eml.js'
import { isDemoAddress, isEmail, setTestTransport } from '../src/services/mailer.js'
import { caseSteps, lastHandover } from '../src/workflow/steps.js'

let baseUrl = '', cif = '', server: ReturnType<ReturnType<typeof createApp>['listen']>
async function call(user: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${baseUrl}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-User': user }, body: body ? JSON.stringify(body) : undefined })
  const data: any = res.headers.get('content-type')?.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer())
  return { status: res.status, data, disposition: res.headers.get('content-disposition') ?? '' }
}
const ok = async (user: string, method: string, path: string, body?: unknown) => {
  const r = await call(user, method, path, body)
  if (r.status >= 400) throw new Error(`${method} ${path} as ${user} -> ${r.status}: ${r.data?.error}`)
  return r.data
}
const step = (user: string, id: string, action: string, comment = 'ok') => ok(user, 'POST', `/cases/${id}/transition`, { action, comment })
const pick = (user: string, id: string) => ok(user, 'POST', `/cases/${id}/claim`)
/** Visible text of a Word file, one table cell / paragraph per "|". */
async function docText(buf: Buffer) {
  const xml = await (await JSZip.loadAsync(buf)).file('word/document.xml')!.async('string')
  return xml.replace(/<\/w:p>/g, '|').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
}
const report = async (user: string, id: string) => docText(await ok(user, 'GET', `/cases/${id}/report.docx`))
const mails = async (user: string, id: string) => (await ok(user, 'GET', '/outbox')).filter((m: any) => m.related_id === id && /_report$/.test(m.template))

beforeAll(async () => {
  await resetDb(); await seedConfig(); await seedUsers()
  for (const c of await seedCustomers()) if ((await get('SELECT entity FROM customers WHERE cif = ?', c))!.entity === 'Retail') { cif = c; break }
  server = createApp().listen(0)
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => { server?.close(); await closeDb() })

describe('standard case: a report at every step', () => {
  let id = ''
  const send = (user: string, body: object) => call(user, 'POST', `/cases/${id}/report-email`, { teams: ['FPI'], subject: 'Report', body: 'Attached.', ...body })

  it('a draft already has an interim report, but nothing to send yet', async () => {
    id = (await ok('u-aisha', 'POST', '/cases', { cif, description: 'Three transfers to a fake platform.' })).id
    const r = await call('u-aisha', 'GET', `/cases/${id}/report.docx`)
    expect(r.disposition).toContain(`${id} Interim Report (Draft) - English.docx`)
    const t = await docText(r.data)
    expect(t).toContain('Interim fraud investigation report')
    expect(t).toContain('Fraud Ops Maker: case prepared|In progress|Aisha Rahman')
    expect(t).toContain('FP&I Investigator: investigation|Not started')
    expect(t).toContain('Risk title|Not provided')
    expect(t).not.toContain('Financial impact') // not reached yet
    expect((await call('u-aisha', 'GET', `/cases/${id}/report-email`)).status).toBe(403)
  })

  it('only the person who completed the last step can send; the draft suggests the next team', async () => {
    await ok('u-aisha', 'PUT', `/cases/${id}`, { fields: { complexity: 'L1', risk_l1: 'Investment Scam', risk_l2: 'Fake Investment', risk_title: 'Crypto platform' }, data: { sourceDetails: { reportingChannel: 'Customer call', dateReported: '2026-11-01' }, recommendation: { category: 'Process' } } })
    await step('u-aisha', id, 'submit')
    await pick('u-layla', id)
    expect((await send('u-layla', {})).status).toBe(403) // has the case, but has not completed the step
    await step('u-layla', id, 'checker_approve', 'Verified by checker.')
    expect((await send('u-aisha', {})).status).toBe(403) // an earlier step's owner
    const d = await ok('u-layla', 'GET', `/cases/${id}/report-email`)
    expect(d.teams.filter((t: any) => t.suggested).map((t: any) => t.id)).toEqual(['FPI'])
    expect(d.teams.every((t: any) => !t.restricted)).toBe(true)
    expect(d.body).toContain('Last step: Checker approved by Layla Nasser')
    expect(d.people.map((p: any) => p.id)).toContain('u-rashid')
    expect(d.people.map((p: any) => p.id)).not.toContain('u-daniel') // HR cannot open this case
  })

  it('validates the recipients and the text', async () => {
    expect((await send('u-layla', { teams: [] })).status).toBe(400)
    expect((await send('u-layla', { teams: ['NOPE'] })).status).toBe(400)
    expect((await send('u-layla', { people: ['u-daniel'] })).status).toBe(400)
    expect((await send('u-layla', { subject: ' ' })).status).toBe(400)
    expect(await mails('u-super', id)).toHaveLength(0)
  })

  it('sends the interim report to the chosen teams with the Word file attached and a real .eml in the vault', async () => {
    await ok('u-layla', 'POST', `/cases/${id}/report-email`, { teams: ['FPI', 'COMPLIANCE'], people: ['u-rashid'], subject: 'Interim â€“ report', body: 'Please review.\nThanks' })
    const [m] = await mails('u-rashid', id)
    expect(m.to_addr).toBe('fpi.team@auronova.example; compliance@auronova.example; rashid.almansoori@auronova.example')
    expect(m.attachments.map((a: any) => a.name)).toEqual([`${id} Interim Report (Approved for Investigation) - English.docx`, `${id} Interim Report (Approved for Investigation) - Arabic.docx`])
    const att = await ok('u-rashid', 'GET', `/outbox/${m.id}/attachments/0`)
    expect(att.length).toBe(m.attachments[0].size)
    expect((await ok('u-rashid', 'GET', `/outbox/${m.id}/attachment`)).equals(att)).toBe(true) // the older link opens the first file
    const ar = await docText(await ok('u-rashid', 'GET', `/outbox/${m.id}/attachments/1`))
    expect(ar).toMatch(/\p{Script=Arabic}/u)
    expect(ar).not.toContain('Interim fraud investigation report') // the Arabic file holds only Arabic wording
    const t = await docText(att)
    expect(t).toContain('Fraud Ops Checker: case checked|Completed|Layla Nasser')
    expect(t).toContain('FP&I Investigator: investigation|Waiting to be picked up')
    expect(t).not.toContain('Financial impact') // nobody has started the investigation

    const c = await ok('u-layla', 'GET', `/cases/${id}`)
    expect(c.case.report_email_at).toBeNull() // only the final report sets this
    expect(c.evidence.filter((e: any) => e.folder === 'Step reports')).toHaveLength(2) // English and Arabic
    const e = c.evidence.find((x: any) => x.folder === 'Emails')
    const eml = (await ok('u-layla', 'GET', `/evidence/${e.id}/download`)).toString()
    expect(e.size).toBe(Buffer.byteLength(eml))
    expect(eml).toMatch(/^From: layla\.nasser@auronova\.example\r\nTo: fpi\.team@/)
    expect(Buffer.from(eml.split('filename=')[1].split('\r\n\r\n')[1].split('\r\n--')[0], 'base64').equals(att)).toBe(true)
    expect(c.audit[0].action).toBe('Interim fraud investigation report sent by email')
    expect(c.audit[0].comment).toBe('To: FP&I, Compliance, Rashid Al Mansoori')
    expect(c.handover.actor).toBe('u-layla') // sending is not a hand-over: it can be sent again
  })

  it('blank amounts are "Not provided", an entered zero is AED 0.00, and all times use one time zone', async () => {
    await pick('u-rashid', id)
    await ok('u-rashid', 'PUT', `/cases/${id}`, { data: { financialImpact: { attempted: 1000, successful: 900, gross: 900, recovery: 0 }, fpiRecommendation: { category: 'System', text: 'Tune the rule.' } } })
    const full = await ok('u-rashid', 'GET', `/cases/${id}`)
    expect([full.data.financialImpact.exposure, full.data.financialImpact.recovery, full.data.financialImpact.net]).toEqual([null, 0, 900])
    const t = await report('u-rashid', id)
    expect(t).toContain('Recovery|AED 0.00')
    expect(t).toContain('Total exposure|Not provided')
    expect(t).toContain('Memo ref no.|Not provided')
    expect(t).toContain('All times: Asia/Dubai, GMT+4')
    const created = full.audit.at(-1).ts as string
    const dubai = new Date(new Date(created).getTime() + 4 * 3600_000).toISOString().slice(0, 16).replace('T', ' ')
    expect(t).toContain(`${dubai}|Aisha Rahman|Case created`)
  })

  it('closing saves the final report without emailing it; sending attaches exactly that file', async () => {
    await step('u-rashid', id, 'inv_submit'); await pick('u-khalid', id); await step('u-khalid', id, 'rev_approve_close')
    let c = await ok('u-khalid', 'GET', `/cases/${id}`)
    const finals = c.evidence.filter((e: any) => e.folder === 'Final Report')
    const saved = finals.find((e: any) => e.name.endsWith(' - English.docx'))
    expect([c.case.frozen, c.case.report_email_at, finals.map((e: any) => e.name).sort()]).toEqual([true, null, [`${id} Final Investigation Report - Arabic.docx`, `${id} Final Investigation Report - English.docx`]])
    expect((await mails('u-super', id)).filter((m: any) => m.template === 'final_report')).toHaveLength(0)
    const d = await ok('u-khalid', 'GET', `/cases/${id}/report-email`)
    expect(d.teams.filter((t: any) => t.suggested).map((t: any) => t.id).sort()).toEqual(['BUSINESS', 'FPI', 'FRAUD_OPS'])
    await ok('u-khalid', 'POST', `/cases/${id}/report-email`, { teams: ['HR_GOV'], subject: d.subject, body: d.body })
    c = await ok('u-khalid', 'GET', `/cases/${id}`)
    expect(c.case.report_email_at).toBeTruthy()
    const m = (await mails('u-super', id)).find((x: any) => x.template === 'final_report')
    expect(m.to_addr).toBe('hr.governance@auronova.example') // only the chosen team
    const att = await ok('u-daniel', 'GET', `/outbox/${m.id}/attachment`) // HR cannot open the case, but was sent the report
    expect(att.equals(await ok('u-khalid', 'GET', `/evidence/${saved.id}/download`))).toBe(true)
    const t = await docText(att)
    expect(t).toContain('FP&I Approver: approval|Not required')
    expect(t).toContain('|Final fraud investigation report|')
    expect(t).not.toContain('Interim report: it covers')
  })
})

describe('whistleblower case: confidentiality', () => {
  it('teams that cannot view the case need a confirmed warning, which is audited; nobody else can open the file', async () => {
    const id = (await ok('u-priya', 'POST', '/cases', { type: 'WHISTLEBLOWER', description: 'Hotline report about a teller' })).id
    await ok('u-priya', 'PUT', `/cases/${id}`, { data: { whistleblower: { allegation: 'SECRET-ALLEGATION', channel: 'Hotline' } } })
    await step('u-priya', id, 'wb_route', 'Teller named in SECRET-ALLEGATION')
    const d = await ok('u-priya', 'GET', `/cases/${id}/report-email`)
    expect(d.teams.filter((t: any) => t.suggested).map((t: any) => t.id)).toEqual(['HR_GOV'])
    expect(d.teams.filter((t: any) => t.restricted).map((t: any) => t.id)).toEqual(['FRAUD_OPS', 'BUSINESS', 'COMPLIANCE', 'OP_RISK'])
    expect(d.people.map((p: any) => p.id)).not.toContain('u-aisha')
    expect(d.body).not.toContain('SECRET-ALLEGATION') // managers can read every email in the outbox

    const mail = { subject: d.subject, body: d.body }
    await ok('u-priya', 'POST', `/cases/${id}/report-email`, { teams: ['HR_GOV'], ...mail })
    const first = (await mails('u-daniel', id))[0]
    expect(await docText(await ok('u-daniel', 'GET', `/outbox/${first.id}/attachment`))).toContain('SECRET-ALLEGATION')
    expect((await mails('u-hassan', id)).map((m: any) => m.id)).toContain(first.id) // the manager sees the email...
    expect((await call('u-hassan', 'GET', `/outbox/${first.id}/attachment`)).status).toBe(403) // ...but not the report
    expect((await call('u-aisha', 'GET', `/outbox/${first.id}/attachment`)).status).toBe(403)

    const refused = await call('u-priya', 'POST', `/cases/${id}/report-email`, { teams: ['HR_GOV', 'FRAUD_OPS'], ...mail })
    expect([refused.status, refused.data.error]).toEqual([400, expect.stringContaining('Confirm the confidentiality warning')])
    await ok('u-priya', 'POST', `/cases/${id}/report-email`, { teams: ['FRAUD_OPS'], confirmConfidential: true, ...mail })
    expect((await ok('u-priya', 'GET', `/cases/${id}`)).audit[0].comment).toContain('Confidentiality warning confirmed by Priya Menon for: Fraud Operations')
    const second = (await mails('u-aisha', id))[0]
    expect((await call('u-aisha', 'GET', `/outbox/${second.id}/attachment`)).status).toBe(200)
    expect((await call('u-aisha', 'GET', `/cases/${id}`)).status).toBe(403) // the case itself stays closed to them

    await pick('u-daniel', id); await step('u-daniel', id, 'wb_close')
    expect(await report('u-daniel', id)).toContain('Final whistleblower investigation report')
  })
})

describe('real email: typed addresses, team addresses, every recipient stored', () => {
  let id = ''
  let outgoing: any[] = []
  let fail: Error | null = null
  const send = (body: object) => call('u-aisha', 'POST', `/cases/${id}/report-email`, { subject: 'Report', body: 'Attached.', ...body })
  const recipients = async (outboxId: number) => (await ok('u-super', 'GET', '/outbox')).find((m: any) => m.id === outboxId).recipients.map((r: any) => [r.address, r.kind, r.status])

  beforeAll(async () => {
    // In-memory SMTP server: keeps each message; refuses "bad@partner.com"; can fail the login.
    setTestTransport({ async sendMail(m: any) {
      if (fail) throw fail
      outgoing.push(m)
      const all = [...m.to, ...(m.cc ?? [])]
      return { messageId: `<m${outgoing.length}@test>`, accepted: all.filter((a: string) => a !== 'bad@partner.com'), rejected: all.filter((a: string) => a === 'bad@partner.com') }
    } })
    id = (await ok('u-aisha', 'POST', '/cases', { cif, description: 'Card skimming at a petrol station.' })).id
    await ok('u-aisha', 'PUT', `/cases/${id}`, { fields: { complexity: 'L1', risk_l1: 'Investment Scam', risk_l2: 'Fake Investment', risk_title: 'Skimming' }, data: { sourceDetails: { reportingChannel: 'Branch', dateReported: '2026-11-02' }, recommendation: { category: 'Process' } } })
    await step('u-aisha', id, 'submit')
  })
  afterAll(() => setTestTransport(null))

  it('typed addresses are checked, sent for real with both files, and every address is stored with its result', async () => {
    expect((await send({ emails: ['not-an-email'] })).data.error).toContain('"not-an-email" is not a valid email address')
    expect((await send({ emails: Array.from({ length: 21 }, (_, i) => `p${i}@partner.com`) })).status).toBe(400)
    const r = await ok('u-aisha', 'POST', `/cases/${id}/report-email`, { teams: ['FPI'], emails: ['Ext.Person@RealBank.ae', 'ext.person@realbank.ae ', 'second@partner.com'], subject: 'Interim report', body: 'Attached.' })
    expect(r.delivery).toEqual({ sent: ['ext.person@realbank.ae', 'second@partner.com'], failed: [], demo: ['fpi.team@auronova.example', 'aisha.rahman@auronova.example'], off: [] })
    expect(outgoing).toHaveLength(1)
    const m = outgoing[0]
    expect([m.to, m.cc, m.replyTo, m.from.address, m.subject]).toEqual([['ext.person@realbank.ae', 'second@partner.com'], undefined, undefined, 'test-sender@mail.test.local', 'Interim report'])
    const status = String((await ok('u-aisha', 'GET', `/cases/${id}`)).case.status).replace(/[^\w ()-]+/g, '-')
    expect(m.attachments.map((a: any) => a.filename)).toEqual([`${id} Interim Report (${status}) - English.docx`, `${id} Interim Report (${status}) - Arabic.docx`])
    expect(m.attachments.every((a: any) => Buffer.isBuffer(a.content) && a.content.length > 1000)).toBe(true)
    expect(await recipients(r.outboxId)).toEqual([
      ['fpi.team@auronova.example', 'team', 'demo'], ['ext.person@realbank.ae', 'typed', 'sent'], ['second@partner.com', 'typed', 'sent'], ['aisha.rahman@auronova.example', 'cc', 'demo']])
    const c = await ok('u-aisha', 'GET', `/cases/${id}`)
    expect(c.audit[0]).toMatchObject({ action: 'Report email delivery', comment: 'Delivered to: ext.person@realbank.ae, second@partner.com' })
    expect(c.audit[1].comment).toBe('To: FP&I, ext.person@realbank.ae, second@partner.com')
    expect((await ok('u-aisha', 'GET', `/cases/${id}/report-email`)).recent).toEqual(['ext.person@realbank.ae', 'second@partner.com'])
  })

  it('an address the mail server refuses fails alone; a refused login fails every address with a reason', async () => {
    const one = await ok('u-aisha', 'POST', `/cases/${id}/report-email`, { emails: ['bad@partner.com', 'good@partner.com'], subject: 'S', body: 'B' })
    expect([one.delivery.sent, one.delivery.failed]).toEqual([['good@partner.com'], [{ address: 'bad@partner.com', error: 'The mail server refused this address.' }]])
    fail = Object.assign(new Error('Invalid login: 535-5.7.8 Username and Password not accepted'), { code: 'EAUTH' })
    try {
      const r = await ok('u-aisha', 'POST', `/cases/${id}/report-email`, { emails: ['third@partner.com'], subject: 'S', body: 'B' })
      expect(r.delivery.failed).toEqual([{ address: 'third@partner.com', error: expect.stringContaining('The mail server refused the login') }])
      const row = (await ok('u-super', 'GET', '/outbox')).find((x: any) => x.id === r.outboxId).recipients.find((x: any) => x.kind === 'typed')
      expect([row.status, row.error]).toEqual(['failed', expect.stringContaining('SMTP_USER and SMTP_PASS')])
      expect((await ok('u-aisha', 'GET', `/cases/${id}`)).audit[0].comment).toContain('Not delivered to third@partner.com')
    } finally { fail = null }
  })

  it('without mail settings nothing is delivered: real addresses are recorded as not sent', async () => {
    setTestTransport(null)
    const saved = [process.env.SMTP_USER, process.env.SMTP_PASS]
    delete process.env.SMTP_USER; delete process.env.SMTP_PASS
    try {
      expect((await ok('u-aisha', 'GET', `/cases/${id}/report-email`)).delivery).toEqual({ on: false, from: null })
      const r = await ok('u-aisha', 'POST', `/cases/${id}/report-email`, { emails: ['fourth@partner.com'], subject: 'S', body: 'B' })
      expect(r.delivery).toMatchObject({ sent: [], failed: [], off: ['fourth@partner.com'] })
      expect(await recipients(r.outboxId)).toEqual([['fourth@partner.com', 'typed', 'off'], ['aisha.rahman@auronova.example', 'cc', 'demo']])
    } finally {
      if (saved[0] !== undefined) process.env.SMTP_USER = saved[0]
      if (saved[1] !== undefined) process.env.SMTP_PASS = saved[1]
    }
  })

  it('the System Administrator sets real team addresses; the team still sees the email in its outbox', async () => {
    setTestTransport({ async sendMail(m: any) { outgoing.push(m); return { messageId: '<team@test>', accepted: m.to, rejected: [] } } })
    expect((await call('u-aisha', 'PUT', '/config/reportTeamEmails', { value: { FPI: 'fpi.desk@realbank.ae' } })).status).toBe(403)
    expect((await call('u-super', 'PUT', '/config/reportTeamEmails', { value: { FPI: 'not valid' } })).status).toBe(400)
    expect((await call('u-super', 'PUT', '/config/reportTeamEmails', { value: { NOPE: 'a@b.com' } })).status).toBe(400)
    await ok('u-super', 'PUT', '/config/reportTeamEmails', { value: { FPI: ' fpi.desk@realbank.ae ', COMPLIANCE: '' } })
    try {
      expect((await ok('u-super', 'GET', '/config')).reportTeamEmails).toEqual({ FPI: 'fpi.desk@realbank.ae' })
      const team = (await ok('u-aisha', 'GET', `/cases/${id}/report-email`)).teams.find((t: any) => t.id === 'FPI')
      expect([team.email, team.demo]).toEqual(['fpi.desk@realbank.ae', false])
      const r = await ok('u-aisha', 'POST', `/cases/${id}/report-email`, { teams: ['FPI'], subject: 'To the FP&I desk', body: 'B' })
      expect(r.delivery.sent).toEqual(['fpi.desk@realbank.ae'])
      expect((await mails('u-rashid', id)).map((x: any) => x.id)).toContain(r.outboxId) // FP&I investigator
      expect((await ok('u-rashid', 'GET', `/outbox/${r.outboxId}/attachments/1`)).length).toBeGreaterThan(1000)
    } finally { await ok('u-super', 'PUT', '/config/reportTeamEmails', { value: {} }) }
  })

  it('on a whistleblower case, a typed address needs the confidentiality confirmation', async () => {
    const wb = (await ok('u-priya', 'POST', '/cases', { type: 'WHISTLEBLOWER', description: 'Hotline report' })).id
    await step('u-priya', wb, 'wb_route', 'Routed')
    const mail = { emails: ['counsel@lawfirm.ae'], subject: 'S', body: 'B' }
    const refused = await call('u-priya', 'POST', `/cases/${wb}/report-email`, mail)
    expect([refused.status, refused.data.error]).toEqual([400, expect.stringContaining('counsel@lawfirm.ae cannot view whistleblower cases')])
    await ok('u-priya', 'POST', `/cases/${wb}/report-email`, { ...mail, confirmConfidential: true })
    expect((await ok('u-priya', 'GET', `/cases/${wb}`)).audit.find((a: any) => a.action.endsWith('sent by email')).comment)
      .toContain('Confidentiality warning confirmed by Priya Menon for: counsel@lawfirm.ae')
  })
})

describe('AI decision buttons: the activity log records the AI recommendation and the choice', () => {
  const ingest = async (body: object) => {
    const c = (await get('SELECT accounts FROM customers WHERE cif = ?', cif))!
    const alertId = (await ok('u-super', 'POST', '/alerts/ingest', { alertDateTime: new Date().toISOString(), riskScore: 80, cif, accountNumber: JSON.parse(c.accounts)[0], txnAmount: 5000, ...body })).id as string
    await run("UPDATE alerts SET assigned_to = 'u-omar', status = 'WIP' WHERE id = ?", alertId)
    return alertId
  }
  const analysed = (alertId: string, verdict: string) => run("INSERT INTO ai_analyses (alert_id, status, verdict, confidence, result) VALUES (?, 'done', ?, 82, '{}') ON CONFLICT (alert_id) DO UPDATE SET status = 'done', verdict = excluded.verdict, confidence = excluded.confidence, result = excluded.result", alertId, verdict)
  const events = async (alertId: string) => (await ok('u-omar', 'GET', `/alerts/${alertId}`)).events.map((e: any) => [e.action, e.comment])
  const detection = { category: 'Detection', scenarioId: 'SC-310', ruleId: 'DSP-R310', ruleName: 'Mule pattern', alertType: 'Mule account' }

  it('Approve, then a decision that agrees', async () => {
    const alertId = await ingest(detection)
    await analysed(alertId, 'Confirmed Fraud')
    await ok('u-omar', 'POST', `/alerts/${alertId}/act`, { kind: 'decide', decision: 'Confirmed Fraud', subClass: 'External fraud', rationale: 'Funds moved out within minutes.', aiChoice: 'approve' })
    expect(await events(alertId)).toContainEqual(['AI recommendation approved', 'AI recommended Confirmed Fraud (82% confidence). "Approve AI decision" was used to fill the form. The final decision (Confirmed Fraud) agrees with the AI.'])
  })
  it('Reject, then the other decision', async () => {
    const alertId = await ingest(detection)
    await analysed(alertId, 'Confirmed Fraud')
    await ok('u-omar', 'POST', `/alerts/${alertId}/act`, { kind: 'decide', decision: 'False Positive', subClass: 'Valid alert-non fraud', rationale: 'Customer confirmed the payment.', aiChoice: 'reject' })
    expect(await events(alertId)).toContainEqual(['AI recommendation rejected', expect.stringContaining('The final decision (False Positive) differs from the AI.')])
  })
  it('a prevention alert maps the verdict to Approve / Reject; no button used', async () => {
    const alertId = await ingest({ category: 'Prevention', mode: 'Real Time', preventionColour: 'Grey', scenarioId: 'SC-600', ruleId: 'DSP-P600', alertType: 'Mule account' })
    await analysed(alertId, 'False Positive')
    await ok('u-omar', 'POST', `/alerts/${alertId}/act`, { kind: 'prevention_decide', decision: 'Approve', reason: 'False positive', description: 'Known payee.' })
    expect(await events(alertId)).toContainEqual(['Decided without the AI decision buttons', 'AI recommended False Positive (82% confidence), i.e. Approve the payment. The final decision (Approve) agrees with the AI.'])
  })
  it('no AI analysis: nothing extra is recorded', async () => {
    const alertId = await ingest(detection)
    await ok('u-omar', 'POST', `/alerts/${alertId}/act`, { kind: 'decide', decision: 'Confirmed Fraud', subClass: 'External fraud', rationale: 'Confirmed.' })
    expect((await events(alertId)).map((e: any) => e[0]).filter((a: string) => a.startsWith('AI') || a.startsWith('Decided without'))).toEqual([])
  })
})

describe('test scenarios', () => {
  it('are for the System Administrator only', async () => {
    expect((await call('u-aisha', 'GET', '/scenarios/status')).status).toBe(403)
    expect((await call('u-super', 'GET', '/scenarios/status')).status).toBe(200)
  })
})

describe('building blocks', () => {
  it('demo addresses are never delivered; typed addresses must be plain, valid addresses', () => {
    expect(['a@auronova.example', 'b@x.test', 'c@foo.invalid', 'd@localhost'].every(isDemoAddress)).toBe(true)
    expect(['a@gmail.com', 'b@bank.ae', 'c@example.com'].some(isDemoAddress)).toBe(false) // example.com is a real domain name, not the .example TLD
    expect(['a@gmail.com', 'first.last+tag@sub.bank.ae'].every(isEmail)).toBe(true)
    expect(['a@b', 'a b@c.com', 'Name <a@b.com>', 'a@-b.com', '@b.com', 'a@b.com\r\nBcc: x@y.com'].some(isEmail)).toBe(false)
  })

  it('a step sent back for rework is open again, and an old approval does not count after a re-open', () => {
    const row = (action: string, actor = 'x') => ({ action, actor, actor_name: actor, ts: '2026-11-01T10:00:00.000Z' })
    const history = ['Case created', 'Submitted to FO Checker', 'Checker approved', 'Submitted to Reviewer', 'Sent to Approver', 'Approver approved', 'Case re-opened'].map((a) => row(a))
    const c = { type: 'STANDARD', status: 'Investigation in progress', owner: 'FPI_INVESTIGATOR', assigned_to: 'x' }
    expect(caseSteps(c, [...history].reverse()).map((s) => s.state)).toEqual(['Completed', 'Completed', 'In progress', 'Not started', 'Not started'])
    const again = [...history, row('Submitted to Reviewer'), row('Reviewer approved and closed')].reverse()
    expect(caseSteps({ ...c, status: 'Final report generated and closed', owner: 'NONE' }, again).map((s) => s.state)).toEqual(['Completed', 'Completed', 'Completed', 'Completed', 'Not required', 'Completed'])
    expect(lastHandover(c, [...history].reverse())?.action).toBe('Case re-opened')
  })

  it('.eml headers cannot be injected and non-ASCII text survives', () => {
    const eml = buildEml({ from: 'a@x.example', to: ['b@x.example'], subject: 'Hi\r\nBcc: evil@x.example â€“ Ã¼'.repeat(3), body: 'GrÃ¼ÃŸe', date: '2026-11-01T10:00:00.000Z' }).toString()
    const head = eml.split('\r\n\r\n')[0]
    expect(head).not.toMatch(/^Bcc:/m)
    const words = [...head.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((m) => Buffer.from(m[1], 'base64').toString()).join('')
    expect(words).toBe('Hi Bcc: evil@x.example â€“ Ã¼'.repeat(3))
    expect(eml).toContain(Buffer.from('GrÃ¼ÃŸe').toString('base64'))
  })
})
