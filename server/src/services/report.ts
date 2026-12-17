// Case report in Word format (FR-CASE-061, 062, 079): available at every step, covering the steps done so far.
// Two files with the same content: one in English, one in Arabic, right to left (wording: reportArabic.ts, typed text: translate.ts).
// v1 assembles the report from case data with a fixed template. The Investigation Copilot (agent #8) will later draft the narrative.
import { existsSync, readFileSync } from 'node:fs'
import { BorderStyle, Document, HeadingLevel, ImageRun, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx'
import { nowIso } from '../db.js'
import { caseSteps } from '../workflow/steps.js'
import { arabicValue, LABELS, type Label } from './reportArabic.js'
import { isTranslatable, translateToArabic } from './translate.js'

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** interim: case still open; final: closed after an investigation; closure: closed at Fraud Ops without an investigation. */
export type ReportKind = 'interim' | 'final' | 'closure'
type CaseRow = Record<string, any>
export function reportKind(c: CaseRow): ReportKind {
  if (c.status === 'Final report generated and closed' || c.status === 'Closed') return 'final'
  return c.status === 'Reject' || c.status === 'Approved and Closed (FO)' ? 'closure' : 'interim'
}
export function reportTitle(c: CaseRow) {
  const what = c.type === 'WHISTLEBLOWER' ? 'whistleblower investigation report' as const : 'fraud investigation report' as const
  return ({ interim: `Interim ${what}`, final: `Final ${what}`, closure: 'Fraud case closure report' } as const)[reportKind(c)]
}
/** The report comes as two files: English and Arabic. */
export type ReportLang = 'en' | 'ar'
export const REPORT_LANGS: ReportLang[] = ['en', 'ar']
export const LANG_NAME: Record<ReportLang, string> = { en: 'English', ar: 'Arabic' }
export const reportLang = (v: unknown): ReportLang => (v === 'ar' ? 'ar' : 'en')
export const reportFileName = (c: CaseRow, lang: ReportLang) =>
  `${c.id} ${{ interim: `Interim Report (${String(c.status).replace(/[^\w ()-]+/g, '-')})`, final: 'Final Investigation Report', closure: 'Case Closure Report' }[reportKind(c)]} - ${LANG_NAME[lang]}.docx`

// Every time in the report is shown in one time zone (the bank's), whatever the server runs in.
function reportZone() {
  const zone = process.env.REPORT_TIMEZONE || 'Asia/Dubai'
  try { new Intl.DateTimeFormat('en-GB', { timeZone: zone }); return zone } catch { return 'Asia/Dubai' }
}
const TZ = reportZone()
const tzFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }) // 2026-12-15 14:45
const TZ_LABEL = `${TZ}, ${new Intl.DateTimeFormat('en-GB', { timeZone: TZ, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((x) => x.type === 'timeZoneName')?.value ?? ''}`
const time = (iso?: string | null) => (iso ? tzFmt.format(new Date(iso)) : '')
/** Date and time with the time zone, for text outside the report (e.g. the drafted email). */
export const reportTime = (iso: string) => `${time(iso)} (${TZ_LABEL})`
/** Calendar date: a plain date stays as entered, a timestamp is converted to the report's time zone. */
const day = (v?: string | null) => (v ? (v.includes('T') ? time(v).slice(0, 10) : v.slice(0, 10)) : '')

// Auronova Consulting palette: navy headings, amber-dark accent line (readable on white), lavender table headers.
const NAVY = '1C2045', ORANGE = 'A0610D', BLUE_100 = 'F3F6FF'
const LOGO = new URL('../../../client/public/auronova-logo.png', import.meta.url)
const logoPara = (ar: boolean) => existsSync(LOGO)
  ? [new Paragraph({ bidirectional: ar, spacing: { after: 120 }, children: [new ImageRun({ type: 'png', data: readFileSync(LOGO), transformation: { width: 150, height: 40 } })] })]
  : []

type Align = { bold?: boolean; italics?: boolean; color?: string; size?: number }
const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === ''
const b = () => ({ style: BorderStyle.SINGLE, size: 4, color: 'E4E7F4' })

/**
 * Runs for one paragraph. In the Arabic part, Latin words, IDs, dates and amounts are kept in their own left-to-right
 * runs, so Word never reorders them inside the right-to-left line.
 */
const LATIN = /[A-Za-z0-9](?:[A-Za-z0-9 .,:@&/_+'’-]*[A-Za-z0-9%])?/g
function runs(text: string, opts: Align, ar: boolean): TextRun[] {
  if (!ar) return [new TextRun({ text, ...opts })]
  const run = (t: string, rightToLeft: boolean) => new TextRun({ text: t, rightToLeft, font: { ascii: 'Calibri', hAnsi: 'Calibri', cs: 'Arial' }, language: { value: 'en-US', bidirectional: 'ar-AE' }, ...opts })
  if (!/\p{Script=Arabic}/u.test(text)) return [run(text, false)]
  const out: TextRun[] = []
  let at = 0
  for (const m of text.matchAll(LATIN)) {
    if (m.index > at) out.push(run(text.slice(at, m.index), true))
    out.push(run(m[0], false))
    at = m.index + m[0].length
  }
  if (at < text.length) out.push(run(text.slice(at), true))
  return out
}

/** How one language words the report. */
interface Wording {
  ar: boolean
  /** A label of the report. */
  L: (k: Label) => string
  /** A value the system produced (status, drop-down, action); a custom value is treated as typed text. */
  V: (v: unknown) => string
  /** As V, but anything unknown (a name) stays as it is. */
  F: (v: unknown) => string
  /** Text typed by a person. */
  T: (v: unknown) => string
  /** A routing comment: typed text, possibly followed by the routing explanation the system added. */
  C: (v: unknown) => string
  notes: string[]
}
const str = (v: unknown) => (blank(v) ? '' : String(v))
const ENGLISH: Wording = { ar: false, L: (k) => k, V: str, F: str, T: str, C: str, notes: [] }
function arabic(typed: (text: string) => string, notes: string[] = []): Wording {
  const T = (v: unknown) => (blank(v) ? '' : typed(String(v).trim()))
  const V = (v: unknown) => (blank(v) ? '' : arabicValue(String(v)) ?? T(v))
  return {
    ar: true, L: (k) => LABELS[k], V, T, notes,
    F: (v) => (blank(v) ? '' : arabicValue(String(v)) ?? String(v)),
    C: (v) => {
      if (blank(v)) return ''
      const [, text, routing] = /^([\s\S]*?)(?:\n(\[Routing [\s\S]+))?$/.exec(String(v).trim())!
      const lines = text.split('\n').map(arabicValue) // a comment written by the system itself is fully known
      return [lines.every((l) => l !== null) ? lines.join(' ') : T(text), routing ? V(routing) : ''].filter(Boolean).join(' ')
    },
  }
}

/** The whole report in one language. */
function render(full: any, w: Wording, generated: string): (Paragraph | Table)[] {
  const { ar, L, V, F, T, C } = w
  const c = full.case, d = full.data, fi = d.financialImpact
  const rec = d.fpiRecommendation?.category ? d.fpiRecommendation : d.recommendation
  const findings = full.activityLog.filter((l: any) => l.include_in_report)
  const isWb = c.type === 'WHISTLEBLOWER'
  // Investigation sections appear once someone has started the investigation (a re-opened case keeps its earlier one).
  const investigated = isWb ? c.status === 'Closed' || (c.status !== 'Draft' && !!c.assigned_to) : !!c.investigator_id || Number(c.reopened_count) > 0

  const p = (text: string, opts: Align = {}) => new Paragraph({ bidirectional: ar, spacing: { after: 80 }, children: runs(text, opts, ar) })
  const cell = (text: string, header = false) => new TableCell({
    shading: header ? { type: ShadingType.CLEAR, color: 'auto', fill: BLUE_100 } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ bidirectional: ar, children: runs(text, { bold: header, size: 18 }, ar) })],
  })
  const table = (headers: Label[], rows: unknown[][]) => new Table({
    visuallyRightToLeft: ar, width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { top: b(), bottom: b(), left: b(), right: b(), insideHorizontal: b(), insideVertical: b() },
    rows: [new TableRow({ tableHeader: true, children: headers.map((x) => cell(L(x), true)) }), ...rows.map((r) => new TableRow({ children: r.map((x) => cell(blank(x) ? '–' : String(x))) }))],
  })
  const yesNo = (v: unknown) => L(v ? 'Yes' : 'No')
  const kv = (pairs: [Label, unknown][]) => table(['Field', 'Value'], pairs.map(([k, v]) => [L(k), typeof v === 'boolean' ? yesNo(v) : blank(v) ? L('Not provided') : v]))
  /** An amount nobody entered is "Not provided"; an entered 0 is AED 0.00. */
  const aed = (n: unknown) => (blank(n) ? null : `AED ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
  let n = 0
  const section = (title: Label, ...body: (Paragraph | Table)[]) => [
    new Paragraph({ heading: HeadingLevel.HEADING_2, bidirectional: ar, keepNext: true, spacing: { before: 280, after: 120 }, children: runs(`${++n}. ${L(title)}`, { color: NAVY, bold: true }, ar) }), ...body]

  return [
    ...logoPara(ar),
    new Paragraph({ bidirectional: ar, children: runs(`Auronova Consulting · ${L('Fraud Prevention & Investigation')}`, { color: ORANGE, bold: true, size: 20 }, ar) }),
    new Paragraph({ heading: HeadingLevel.TITLE, bidirectional: ar, spacing: { after: 120 }, children: runs(L(reportTitle(c)), { color: NAVY, bold: true, size: 40 }, ar) }),
    p(`${L('Case')} ${c.id} · ${L('Status')}: ${V(c.status)} · ${L('Generated')} ${generated} · ${L('All times')}: ${TZ_LABEL}`, { italics: !ar }),
    ...(reportKind(c) === 'interim' ? [p(L('Interim report: it covers the steps completed so far. Later sections are added as the case moves on.'), { italics: !ar })] : []),
    p(L('CONFIDENTIAL. Prepared under the Chinese-wall policy. Do not share STR content with the customer.'), { italics: !ar }),
    ...w.notes.map((t) => p(t)),

    ...section('Progress', table(['Step', 'Status', 'By', 'Completed'], caseSteps(c, full.audit).map((s) => [V(s.step), V(s.state), F(s.by), time(s.at)]))),

    ...section('Case summary', kv([
      ['Case ID', c.id], ['Entity', F(c.entity)], ['Origin', V(c.origin)],
      ...(isWb && !c.cif ? [] : [['Customer', c.customer_name || c.cif ? `${c.customer_name ?? L('Not provided')} (${L('CIF')} ${c.cif ?? L('Not provided')})` : null] as [Label, unknown]]),
      ['Risk Category (L1 / L2)', blank(c.risk_l1) && blank(c.risk_l2) ? null : `${V(c.risk_l1) || L('Not provided')} / ${V(c.risk_l2) || L('Not provided')}`], ['Risk title', V(c.risk_title)], ['Complexity', c.complexity], ['Created', day(c.created_at)],
      ...(investigated && !isWb ? [
        ['Date reported to FP&I', day(d.investigation?.dateReportedToFpi)], ['Unit / Branch', T(d.investigation?.unitBranch)], ['Fraud', d.investigation?.isFraud],
        ['Reportable in MIS', d.investigation?.reportableMis], ['Reportable in OpRisk', d.investigation?.reportableOpRisk],
      ] as [Label, unknown][] : []),
    ])),

    ...section('Background', p(T(d.details?.description) || L('Not provided'))),
    ...(isWb ? section('Whistleblower allegation', kv([['Channel', T(d.whistleblower?.channel)], ['Allegation', T(d.whistleblower?.allegation)], ...(investigated ? [['HR / Governance outcome', T(d.whistleblower?.hrOutcome)] as [Label, unknown]] : [])])) : []),

    ...section('Parties involved', full.parties.length ? table(['Type', 'Name', 'Reference', 'Suspect', 'Blacklist'], full.parties.map((x: any) => [V(x.kind), x.name, x.ref, yesNo(x.suspect), yesNo(x.blacklist)])) : p(L('None recorded.'))),

    ...(isWb && !full.transactions.length ? [] : section('Transactions', full.transactions.length ? table(['Date', 'Txn ID', 'Type', 'Amount', 'AED', 'Beneficiary'], full.transactions.map((t: any) => [day(t.date), t.txn_id, V(t.type), `${t.currency} ${t.amount}`, t.amount_aed, `${t.beneficiary_name ?? ''} ${t.beneficiary_account ?? ''}`.trim()])) : p(L('No transactions selected (non-financial case).')))),

    ...(investigated ? [
      ...(isWb ? [] : section('Financial impact', kv([['Attempted fraud', aed(fi.attempted)], ['Successful fraud', aed(fi.successful)], ['Near miss', aed(fi.nearMiss)], ['Potential loss', aed(fi.potential)],
        ['Gross loss', aed(fi.gross)], ['Recovery', aed(fi.recovery)], ['Net loss (computed)', blank(fi.gross) ? null : aed(fi.net)], ['Total exposure', aed(fi.exposure)], ['Memo ref no.', fi.memoRef]]))),
      ...section('Investigation findings', ...(findings.length ? findings.map((l: any) => p(`${l.date} · ${T(l.finding || l.description)}${l.checklist_id ? ` (${L('checklist')} ${l.checklist_id})` : ''}`)) : [p(L('No findings were marked "Include in final report".'))])),
      ...(isWb && !full.checklist.length ? [] : section('Checklist status', full.checklist.length ? table(['ID', 'Item', 'Owner', 'Target', 'Status'], full.checklist.map((i: any) => [i.id, V(i.title), i.assigned_name, i.target_date, V(i.status)])) : p(L('No checklist yet.')))),
    ] : []),

    ...(isWb ? [] : section('Recommendation', kv([['Category', V(rec?.category)], ['Type', V(rec?.type)], ['Issue', V(rec?.issue)], ['Action', V(rec?.action)], ['Recommendation', T(rec?.text)], ...(investigated ? [['STR required', rec?.strRequired] as [Label, unknown]] : [])]))),

    ...section('Evidence', full.evidence.length ? table(['Folder', 'Document', 'Source', 'Uploaded'], full.evidence.map((e: any) => [F(e.folder), e.name, F(e.source), day(e.uploaded_at)])) : p(L('None recorded.'))),

    ...section('Workflow history', table(['When', 'Who', 'Action', 'Comment'], [...full.audit].reverse().slice(-25).map((a: any) => [time(a.ts), F(a.actor_name), V(a.action), C(a.comment)]))),
  ]
}

/** The real names and identifiers on the case, so masking recognises them inside typed text. */
function knownValues(full: any) {
  // People are often mentioned by part of their name only.
  const person = (name?: string | null) => ({ name, full_name: String(name ?? '').split(/\s+/).filter((x) => x.length >= 4) })
  return {
    customer: { ...person(full.case.customer_name), cif: full.case.cif },
    parties: full.parties.map((x: any) => ({ ...(x.kind === 'Third party' ? { name: x.name } : person(x.name)), account: x.ref, ...x.details, tl: x.details?.tradeLicense, details_of: { name: x.details?.reportingManager } })),
    staff: [...new Set([...Object.values(full.people), ...full.audit.map((a: any) => a.actor_name), ...full.checklist.map((i: any) => i.assigned_name)])].filter((x) => x && x !== 'system').map((x) => person(String(x))),
    transactions: full.transactions.map((t: any) => ({ txn_id: t.txn_id, account: t.account, beneficiary_name: t.beneficiary_name, beneficiary_account: t.beneficiary_account })),
  }
}

/** The Arabic wording of one report: typed text is machine translated (never for a whistleblower case), marked with *. */
async function arabicWording(full: any, generated: string): Promise<Wording> {
  const c = full.case, isWb = c.type === 'WHISTLEBLOWER'
  // First pass: find the typed text the Arabic report shows.
  const typed = new Set<string>()
  render(full, arabic((t) => { typed.add(t); return t }), generated)
  const translations = isWb ? new Map<string, string>() : await translateToArabic(c.id, [...typed], knownValues(full))
  const notes = [
    translations.size ? '* ترجمة آلية لنص كُتب بالإنجليزية. النص الأصلي موجود في النسخة الإنجليزية من هذا التقرير.' : '',
    isWb ? (typed.size ? 'النصوص التي كتبها المستخدمون في قضايا بلاغات المخالفات تظهر بلغتها الأصلية، ولا تُرسل إلى الترجمة الآلية حفاظًا على السرية.' : '')
      : [...typed].some((t) => isTranslatable(t) && !translations.has(t)) ? 'تظهر بعض النصوص بلغتها الأصلية لأن الترجمة الآلية لم تكن متاحة عند إصدار التقرير.' : '',
  ].filter(Boolean)
  return arabic((t) => (translations.has(t) ? `${translations.get(t)} *` : t), notes)
}

function docx(full: any, w: Wording, generated: string) {
  const c = full.case
  return Packer.toBuffer(new Document({
    creator: 'Auronova Consulting · Agentic Fraud Risk Framework',
    title: `${c.id} ${w.ar ? LABELS[reportTitle(c)] : reportTitle(c)}`,
    styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } },
    sections: [{ children: render(full, w, generated) }],
  }))
}

/** The report in one language, as a Word file. */
export async function buildCaseReport(full: any, lang: ReportLang): Promise<Buffer> {
  const generated = time(nowIso())
  return docx(full, lang === 'ar' ? await arabicWording(full, generated) : ENGLISH, generated)
}

/** Both files of the report, generated at the same moment. */
export async function buildCaseReports(full: any): Promise<Record<ReportLang, Buffer>> {
  const generated = time(nowIso())
  const [en, ar] = await Promise.all([docx(full, ENGLISH, generated), arabicWording(full, generated).then((w) => docx(full, w, generated))])
  return { en, ar }
}
