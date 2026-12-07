// Rules-based auto-fill of case fields (no AI). Pure functions: the service gathers the facts, these rules turn them into
// proposed values with their source, decide which fields may be filled, build the QA checks for reviewer stages and the
// draft comments for every workflow action. A value a person entered is never overwritten.
import { RISK_CATEGORIES } from '../../../shared/src/index.js'
import { computeImpact, validateImpact } from './financial.js'

// ---------- Configurable mapping tables (config key "autofill"; these are the defaults) ----------
export interface AutofillConfig {
  /** Fraud typology (from the alert) -> Risk category L1, L2, title. */
  riskByTypology: Record<string, [string, string, string]>
  /** Risk category L1 -> recommendation category, type, issue, action. */
  recommendationByRisk: Record<string, [string, string, string, string]>
  /** Without an alert: total fraud above this (AED) -> complexity L2. */
  complexityL2AboveAed: number
  /** Successful fraud above this (AED) -> Central Bank STR required. */
  strAboveAed: number
  /** Risk categories that always need an STR. */
  strRiskCategories: string[]
  /** Related transactions: same beneficiary within this many days of the alerted transaction. */
  relatedTxnWindowDays: number
  /** Known merchants and billers (utilities, retailers, airlines...): a payment to one is never treated as a fraud beneficiary. */
  knownMerchants: string[]
}
export const AUTOFILL_DEFAULTS: AutofillConfig = {
  riskByTypology: {
    'Account takeover': ['External Fraud', 'Account Takeover', 'Device swap'],
    'Velocity breach': ['External Fraud', 'Account Takeover', 'Device swap'],
    'Behavioural deviation': ['External Fraud', 'Account Takeover', 'Device swap'],
    'Device anomaly': ['External Fraud', 'Account Takeover', 'Device swap'],
    Phishing: ['External Fraud', 'Phishing / Vishing', 'Phishing link'],
    Pharming: ['External Fraud', 'Phishing / Vishing', 'Phishing link'],
    'Malware / remote access': ['Cyber Security', 'Malware / Intrusion', 'Remote access trojan'],
    'Mule account': ['Mule Account', 'Mule Network', 'Recruited mule'],
    'Advance fee scam': ['Advance Fee Scam', 'Advance Fee', 'Lottery / prize'],
    'Investment scam': ['Investment Scam', 'Fake Investment', 'Crypto platform'],
    'High-risk counterparty': ['Investment Scam', 'Fake Investment', 'Crypto platform'],
    'Staff anomaly': ['Internal Fraud', 'Staff Misconduct', 'Unauthorised access'],
  },
  recommendationByRisk: {
    'External Fraud': ['Process', 'Generic', 'Weak customer authentication', 'Customer awareness campaign'],
    'Card Fraud': ['System', 'Generic', 'Weak customer authentication', 'Strengthen control'],
    'Cyber Security': ['System', 'Non-Generic', 'Third-party exposure', 'Strengthen control'],
    'Mule Account': ['Process', 'Generic', 'Delayed hold on beneficiary', 'Strengthen control'],
    'Investment Scam': ['People', 'Generic', 'Process control gap', 'Customer awareness campaign'],
    'Advance Fee Scam': ['People', 'Generic', 'Training gap', 'Customer awareness campaign'],
    'Internal Fraud': ['People', 'Non-Generic', 'Process control gap', 'Disciplinary review'],
    'Group Compliance': ['Process', 'Non-Generic', 'Process control gap', 'Update procedure'],
    'Fraudulent Enquiries': ['Process', 'Generic', 'Training gap', 'Staff awareness session'],
  },
  complexityL2AboveAed: 20000,
  strAboveAed: 50000,
  strRiskCategories: ['Mule Account', 'Advance Fee Scam', 'Internal Fraud'],
  relatedTxnWindowDays: 7,
  knownMerchants: ['Carrefour', 'DEWA', 'Etisalat', 'du', 'Noon.com', 'Amazon AE', 'Air Arabia', 'Emirates', 'flydubai', 'ADNOC', 'ENOC', 'Lulu Hypermarket',
    'Talabat', 'Careem', 'Salik', 'Rent - Al Futtaim', 'Al Futtaim', 'Salary - ACME LLC'],
}

/** Is this payee a known merchant / biller (case-insensitive, exact name)? */
export const isKnownMerchant = (cfg: AutofillConfig, name: string | null | undefined) =>
  !!name && (cfg.knownMerchants ?? []).some((m) => m.toLowerCase() === name.trim().toLowerCase())

/** Fields the system holds no data for (only the customer or the investigation can tell): "enter manually". */
export const MANUAL_FIELDS: Record<'MAKER' | 'INVESTIGATOR', string[]> = {
  MAKER: ['Scam reach-out method, type and number', 'Source of compromise', 'SR actioned time', 'Withdrawn from beneficiary after reporting'],
  INVESTIGATOR: ['Unit / Branch involved', 'Memo ref no.'],
}

// ---------- Types ----------
export type Stage = 'MAKER' | 'CHECKER' | 'INVESTIGATOR' | 'REVIEWER' | 'APPROVER' | 'HR_GOV' | 'NONE'
export interface Meta { value: unknown; source: string; at: string; checkedBy?: string; checkedAt?: string }
export type MetaMap = Record<string, Meta>
export interface Proposal { path: string; value: unknown; source: string }
export interface Txn { txn_id: string; date: string; amount_aed: number; type: string; channel: string | null; beneficiary_name: string | null; beneficiary_account: string | null; counterparty_bank: string | null; debit: boolean }
export interface Facts {
  c: Record<string, any> // the case row (columns)
  d: Record<string, any> // case data (sections)
  alert: Record<string, any> | null
  customer: Record<string, any> | null
  txns: Txn[]
  /** Balance on the account just before the first fraud debit. */
  balanceBefore: number | null
  /** Prevention alerts on this case's transactions (other than the case's own alert) that were rejected or are still held. */
  preventionSavedAed: number
  preventedCount: number
  recoveredAed: number
  reportable: { mis: boolean; oprisk: boolean } | null
  cfg: AutofillConfig
}

// ---------- Paths ----------
/** "fields.risk_l1" is a case column; anything else ("financialSummary.amountLost") lives in the case data. */
export function readPath(c: Record<string, any>, d: Record<string, any>, path: string): unknown {
  if (path.startsWith('fields.')) return c[path.slice(7)]
  const [s, k] = path.split('.')
  return d?.[s]?.[k]
}
export const sameValue = (a: unknown, b: unknown) => String(a ?? '') === String(b ?? '')
const isBlankish = (v: unknown) => v === null || v === undefined || v === '' || v === 0 || v === false

/** Values the system puts in a brand-new case: they count as "not entered by a person". */
const SYSTEM_DEFAULTS: Record<string, (v: unknown) => boolean> = {
  'details.source': (v) => v === 'External',
  'details.description': (v) => typeof v === 'string' && /^Created from alert /.test(v),
  'customer.customerRole': (v) => v === 'Victim',
  'investigation.isFraud': (v) => v === true,
}

/** May the rules write this field? Blank / system default / an earlier auto value nobody changed. */
export function fillable(current: unknown, meta: Meta | undefined, path: string): boolean {
  if (meta && sameValue(current, meta.value)) return true
  if (isBlankish(current)) return true
  return !!SYSTEM_DEFAULTS[path]?.(current)
}

const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
const day = (iso?: string | null) => (iso ? String(iso).slice(0, 10) : '')
const sum = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100
const typologyOf = (f: Facts) => f.c.typology ?? f.alert?.typology ?? f.alert?.alert_type ?? null
const debits = (f: Facts) => f.txns.filter((t) => t.debit)
const uniq = <T,>(xs: T[]) => [...new Set(xs.filter(Boolean))]

/**
 * Precautionary steps copied from the alert are pre-ticked suggestions (alert-type mapping, FR-ALT-021). Only a step
 * with something recorded against it (a date, an amount, a reference) is evidence the action was actually taken.
 */
export const recordedSteps = (d: Record<string, any>) => (d.precautions ?? []).filter((p: any) => Object.values(p.vals ?? {}).some((v) => String(v ?? '').trim()))
const valuesOf = (p: any) => Object.entries(p.vals ?? {}).filter(([, v]) => String(v ?? '').trim()).map(([k, v]) => `${k}: ${v}`).join(', ')
/** Counterparty names shared by unrelated payments: never used to match transactions. */
const GENERIC_COUNTERPARTY = /unknown|unrecognised|cash|atm|transfer|beneficiary/i

/**
 * Debits of the customer to the alerted transaction's beneficiary within the window. Matched on the beneficiary IBAN;
 * the counterparty name is used only when there is no IBAN and the name is specific (not "Unknown beneficiary").
 */
export function relatedTransactions<T extends Record<string, any>>(alerted: T | null, candidates: T[], windowDays: number, already: Set<string>): T[] {
  if (!alerted) return []
  const t0 = new Date(alerted.date).getTime()
  const byName = !alerted.iban && alerted.counterparty && !GENERIC_COUNTERPARTY.test(alerted.counterparty)
  return candidates.filter((t) => t.id !== alerted.id && !already.has(t.id) && t.amount < 0
    && Math.abs(new Date(t.date).getTime() - t0) <= windowDays * 86400_000
    && (alerted.iban ? t.iban === alerted.iban : byName && t.counterparty === alerted.counterparty))
}

/** Risk class to work from: the one already on the case wins over the typology mapping. */
function effectiveRisk(f: Facts): { l1: string | null; l2: string | null; title: string | null; mapped: [string, string, string] | null; src: string } {
  const typ = typologyOf(f)
  const m = typ ? f.cfg.riskByTypology[typ] : undefined
  const valid = m && RISK_CATEGORIES[m[0]]?.[m[1]]?.includes(m[2]) ? m : null
  if (f.c.risk_l1 && (!valid || f.c.risk_l1 !== valid[0])) return { l1: f.c.risk_l1, l2: f.c.risk_l2 ?? null, title: f.c.risk_title ?? null, mapped: null, src: `Risk category "${f.c.risk_l1}" on the case` }
  if (!valid) return { l1: f.c.risk_l1 ?? null, l2: f.c.risk_l2 ?? null, title: f.c.risk_title ?? null, mapped: null, src: 'Risk category on the case' }
  let title = valid[2]
  if (valid[0] === 'Investment Scam' && debits(f).some((t) => /\bfx\b|forex/i.test(t.beneficiary_name ?? ''))) title = 'Forex platform'
  return { l1: valid[0], l2: valid[1], title, mapped: [valid[0], valid[1], title], src: `Fraud typology "${typ}"${f.alert ? ` (alert ${f.alert.id})` : ''}` }
}

/** Money facts shared by both data-entry stages. */
export function money(f: Facts) {
  const prevBlocked = f.alert?.category === 'Prevention' && f.alert?.decision === 'Reject'
  const blockedTxn = prevBlocked ? f.alert?.txn_ref : null
  const lostTxns = debits(f).filter((t) => t.txn_id !== blockedTxn)
  const lien = (f.d.precautions ?? []).filter((p: any) => p.step === 'Lien Amount').map((p: any) => Number(String(p.vals?.['Amount (AED)'] ?? '').replace(/[^0-9.]/g, '')) || 0)
  const blockedAmount = blockedTxn ? sum(debits(f).filter((t) => t.txn_id === blockedTxn).map((t) => t.amount_aed)) : 0
  return {
    lost: sum(lostTxns.map((t) => t.amount_aed)),
    /** Fraud Ops "amount blocked / saved": payments stopped before leaving + money frozen by a lien. */
    saved: sum([...lien, f.preventionSavedAed, blockedAmount]),
    /** Attempts that never left the bank (near miss). A lien is not one: it holds money that already left. */
    blocked: sum([f.preventionSavedAed, blockedAmount]),
    recovered: f.recoveredAed,
    lienAed: sum(lien),
    count: lostTxns.length,
  }
}

// ---------- Fraud Ops Maker ----------
export function proposeMaker(f: Facts): Proposal[] {
  const out: Proposal[] = []
  const P = (path: string, value: unknown, source: string) => { if (value !== undefined && value !== null && value !== '') out.push({ path, value, source }) }
  const typ = typologyOf(f)
  const m = money(f)
  const a = f.alert

  // Risk classification from the typology, only when the case has none (or the same one) yet; a class a person chose
  // stays, and everything below (source, description, recommendation) follows the class actually on the case.
  const risk = effectiveRisk(f)
  if (risk.mapped) { P('fields.risk_l1', risk.mapped[0], risk.src); P('fields.risk_l2', risk.mapped[1], risk.src); P('fields.risk_title', risk.mapped[2], risk.src) }
  // Complexity: the alert's triage, else the amount.
  if (a?.complexity) P('fields.complexity', a.complexity === 'High' ? 'L2' : 'L1', `Alert ${a.id} triage: ${a.complexity} complexity`)
  else if (m.lost > 0) P('fields.complexity', m.lost > f.cfg.complexityL2AboveAed ? 'L2' : 'L1', `Amount lost AED ${fmt(m.lost)} vs L2 threshold AED ${fmt(f.cfg.complexityL2AboveAed)}`)

  // Details
  P('details.description', describe(f, m, risk), 'Template from the alert, customer and case transactions')
  const internal = risk.l1 === 'Internal Fraud' || (!risk.l1 && typ === 'Staff anomaly')
  if (risk.l1 || typ) P('details.source', internal ? 'Internal' : 'External', risk.l1 ? `Risk category "${risk.l1}"` : `Fraud typology "${typ}"`)
  if (f.c.origin === 'CRM service request') P('details.customerComplaint', true, `Case raised from CRM service request ${f.c.sr_number ?? ''}`.trim())

  // Customer role
  const role = ({ VICTIM: 'Victim', MULE: 'Beneficiary / Mule', STAFF: 'Staff' } as Record<string, string>)[a?.alerted_entity_type ?? '']
  if (role) P('customer.customerRole', role, `Alert ${a!.id}: alerted entity type ${a!.alerted_entity_type}`)

  // Source details
  const channel = ({ 'Alert decision': 'Alert (DSP)', 'CRM service request': 'CRM service request', 'Manual - FP&I': 'Internal referral' } as Record<string, string>)[f.c.origin]
  if (channel) P('sourceDetails.reportingChannel', channel, `Case origin "${f.c.origin}"`)
  P('sourceDetails.dateReported', day(f.c.created_at), 'Case creation date')
  const first = debits(f).map((t) => t.date).sort()[0] ?? a?.created_at
  if (first) P('sourceDetails.firstFraudAt', String(first).slice(0, 16), debits(f).length ? 'Earliest fraud transaction on the case' : `Alert ${a?.id} time`)
  // Scam reach-out method / type and the source of compromise are not in any system: the customer has to say (manual).

  // Financial summary
  if (f.balanceBefore !== null) P('financialSummary.balanceAtFraud', f.balanceBefore, 'Account balance just before the first fraud transaction')
  if (m.lost > 0) P('financialSummary.amountLost', m.lost, `Sum of ${m.count} debit transaction(s) on the case`)
  if (m.saved > 0) P('financialSummary.amountSaved', m.saved, [m.lienAed ? `lien AED ${fmt(m.lienAed)} (alert precaution)` : '', f.preventionSavedAed || f.alert?.decision === 'Reject' ? 'blocked / held prevention payments' : ''].filter(Boolean).join(' + '))
  if (m.recovered > 0) P('financialSummary.amountRecovered', m.recovered, 'Approved recovery entries')
  if (f.preventedCount > 0) P('financialSummary.preventedCount', f.preventedCount, 'Rejected prevention alerts on the case transactions')

  // Mandatory actions: only steps with something recorded against them (a pre-ticked suggestion proves nothing).
  // No emails are sent by auto-fill.
  const steps = new Map<string, any>(recordedSteps(f.d).map((p: any) => [p.step, p]))
  const police = steps.get('Case Reported to Police by Email') ?? steps.get('Case Reported to Police by Call')
  if (police) {
    P('mandatoryActions.reportedToPolice', true, `Alert precaution: ${police.step} (${valuesOf(police)})`)
    P('mandatoryActions.policeChannel', police.step.endsWith('Email') ? 'Email' : 'Call', `Alert precaution: ${police.step}`)
  }
  const contacted = steps.get('Victim Customer Contacted')
  if (contacted) P('mandatoryActions.customerContacted', true, `Alert precaution: Victim Customer Contacted (${valuesOf(contacted)})`)
  const biz = steps.get('Business Notified') ?? steps.get('Cards Business Informed')
  if (biz) P('mandatoryActions.businessNotified', true, `Alert precaution: ${biz.step} (${valuesOf(biz)}; email already sent)`)
  const fpi = steps.get('FP&I Notified')
  if (fpi) P('mandatoryActions.fpiNotified', true, `Alert precaution: FP&I Notified (${valuesOf(fpi)}; email already sent)`)
  else if (f.c.origin === 'Alert decision') P('mandatoryActions.fpiNotified', true, 'FP&I emailed when the case was created from the alert')

  // Recommendation from the risk category the case will carry.
  const rec = risk.l1 ? f.cfg.recommendationByRisk[risk.l1] : undefined
  if (rec) {
    const src = `Risk category "${risk.l1}"`
    P('recommendation.category', rec[0], src); P('recommendation.type', rec[1], src); P('recommendation.issue', rec[2], src); P('recommendation.action', rec[3], src)
    P('recommendation.text', `Issue identified: ${rec[2].toLowerCase()} (${risk.l1}${risk.l2 ? ` / ${risk.l2}` : ''}; ${m.count} transaction(s), AED ${fmt(m.lost)} lost${m.saved ? `, AED ${fmt(m.saved)} saved` : ''}). Recommended action: ${rec[3].toLowerCase()}.`, `Template for risk category "${risk.l1}"`)
  }
  return out
}

function describe(f: Facts, m: ReturnType<typeof money>, risk: ReturnType<typeof effectiveRisk>): string {
  const c = f.c, a = f.alert
  const who = c.customer_name ? `${c.customer_name} (CIF ${c.cif}${c.segment ? `, ${c.segment}` : ''}; ${c.entity} entity)` : `Customer CIF ${c.cif ?? 'unknown'}`
  const typ = typologyOf(f)
  const what = risk.l1 ? `${risk.l1}${risk.l2 ? ` / ${risk.l2}` : ''}` : typ ?? 'fraud'
  const ds = debits(f).map((t) => t.date).sort()
  const bens = uniq(debits(f).map((t) => t.beneficiary_name ?? t.beneficiary_account ?? ''))
  const chans = uniq(debits(f).map((t) => t.channel ?? ''))
  const parts = [
    `${who}: suspected ${what}.`,
    m.count ? `${m.count} debit transaction(s) on the case totalling AED ${fmt(m.lost)} between ${day(ds[0])} and ${day(ds.at(-1))}${bens.length ? `, sent to ${bens.slice(0, 3).join(', ')}` : ''}${chans.length ? ` via ${chans.join(' / ')}` : ''}.` : '',
    m.saved ? `AED ${fmt(m.saved)} blocked or held.` : '',
    a ? `Raised from alert ${a.id} (rule ${a.rule_id} ${a.rule_name ?? ''}); alert decision ${a.decision ?? 'pending'}${a.sub_class ? ` / ${a.sub_class}` : ''}.` : c.sr_number ? `Raised from CRM service request ${c.sr_number}.` : '',
    a?.rationale ? `Analyst rationale: ${a.rationale}` : '',
  ]
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
}

// ---------- FP&I Investigator ----------
export function proposeInvestigator(f: Facts): Proposal[] {
  const out: Proposal[] = []
  const P = (path: string, value: unknown, source: string) => { if (value !== undefined && value !== null && value !== '') out.push({ path, value, source }) }
  const fs = f.d.financialSummary ?? {}
  const m = money(f)
  const lost = Number(fs.amountLost) || m.lost
  const recovered = Math.max(Number(fs.amountRecovered) || 0, f.recoveredAed)
  const fsSrc = Number(fs.amountLost) ? 'Fraud Ops financial summary' : 'Case transactions'

  // Unit / branch involved is an investigation finding (which bank unit or branch was involved): manual.
  if (f.alert?.decision === 'Confirmed Fraud' || f.alert?.decision === 'Reject') P('investigation.isFraud', true, `Alert ${f.alert.id} decision: ${f.alert.decision}`)
  if (f.reportable?.mis) P('investigation.reportableMis', true, `Reportable mapping for "${f.c.risk_l1}"`)
  if (f.reportable?.oprisk) P('investigation.reportableOpRisk', true, `Reportable mapping for "${f.c.risk_l1}"`)

  // Financial impact (FR-CASE-043..045), built so the validations pass by construction:
  //   attempted = money that left + payments blocked before leaving; near miss = the blocked payments only;
  //   successful = gross = money that left; potential loss = what is still at risk after the lien hold and recoveries.
  const recovery = Math.min(recovered, lost)
  const held = Math.min(m.lienAed, Math.max(0, lost - recovery))
  const impact = computeImpact({ attempted: lost + m.blocked, successful: lost, nearMiss: m.blocked, potential: Math.max(0, lost - held - recovery), gross: lost, recovery, exposure: lost + m.blocked, currency: 'AED' })
  if (lost > 0 || m.blocked > 0) {
    P('financialImpact.attempted', impact.attempted, `${fsSrc}: AED ${fmt(lost)} that left the bank + AED ${fmt(m.blocked)} blocked before leaving`)
    P('financialImpact.successful', impact.successful, `${fsSrc}: amount lost (money that left the bank)`)
    P('financialImpact.nearMiss', impact.nearMiss, m.blocked ? 'Payments blocked before leaving the bank (prevention)' : 'No payment was blocked before leaving the bank')
    P('financialImpact.gross', impact.gross, 'Gross loss = successful fraud')
    if (impact.recovery) P('financialImpact.recovery', impact.recovery, 'Amount recovered (financial summary / approved recoveries)')
    P('financialImpact.potential', impact.potential, `Successful fraud AED ${fmt(lost)}${held ? ` − AED ${fmt(held)} held by lien` : ''}${recovery ? ` − AED ${fmt(recovery)} recovered` : ''}`)
    P('financialImpact.exposure', impact.exposure, 'Total exposure = attempted fraud')
    P('financialImpact.currency', 'AED', 'Reporting currency')
  }

  // Investigator recommendation: starts from the Fraud Ops one.
  const fo = f.d.recommendation ?? {}
  const l1 = f.c.risk_l1
  const rec = l1 ? f.cfg.recommendationByRisk[l1] : undefined
  const pick = (k: string, i: number) => fo[k] || rec?.[i]
  const src = fo.category ? 'Fraud Ops recommendation' : `Risk category "${l1}"`
  P('fpiRecommendation.category', pick('category', 0), src); P('fpiRecommendation.type', pick('type', 1), src)
  P('fpiRecommendation.issue', pick('issue', 2), src); P('fpiRecommendation.action', pick('action', 3), src)
  // The Fraud Ops text is not repeated here (it is on the case already): one clear statement of the findings.
  if (pick('issue', 2)) P('fpiRecommendation.text', `Investigation of ${[l1, f.c.risk_l2].filter(Boolean).join(' / ')} confirms the issue: ${String(pick('issue', 2)).toLowerCase()}. Successful fraud AED ${fmt(lost)}${held ? `, AED ${fmt(held)} held by lien` : ''}, recovered AED ${fmt(recovery)}, net loss AED ${fmt(impact.net ?? 0)}. Recommended action: ${String(pick('action', 3) ?? '').toLowerCase()}.`, 'Template from the Fraud Ops recommendation and the financial impact')
  const strCat = l1 && f.cfg.strRiskCategories.includes(l1)
  if (strCat || lost > f.cfg.strAboveAed) P('fpiRecommendation.strRequired', true, strCat ? `Risk category "${l1}" always needs an STR` : `Successful fraud AED ${fmt(lost)} above AED ${fmt(f.cfg.strAboveAed)}`)
  return out
}

/**
 * Beneficiary accounts that received the fraud: the alerted transaction's beneficiary (and the related transactions to
 * it). Without an alerted transaction nothing is assumed: other payments on the case may be ordinary merchants.
 */
export function fraudBeneficiaries(f: Facts): string[] {
  const alerted = alertedTxn(f)
  return alerted?.debit && alerted.beneficiary_account && !isKnownMerchant(f.cfg, alerted.beneficiary_name) ? [alerted.beneficiary_account] : []
}
export const alertedTxn = (f: Facts) => (f.alert?.txn_ref ? f.txns.find((t) => t.txn_id === f.alert!.txn_ref) : undefined)

/** Things the person should look at that the rules deliberately did not fill. */
export function autofillNotes(f: Facts): string[] {
  const t = alertedTxn(f)
  return t?.debit && isKnownMerchant(f.cfg, t.beneficiary_name)
    ? [`The alerted payment went to ${t.beneficiary_name}, a known merchant / biller: it was not added as a suspect party. Check that this is the right transaction.`]
    : []
}

/** Values the system copies into a new case (not entered by a person), which a better-founded rule value may replace. */
export function isSystemValue(f: Facts, path: string, current: unknown): boolean {
  return path === 'sourceDetails.firstFraudAt' && !!f.alert && sameValue(current, f.alert.created_at)
}

/** Draft diary entries from facts already in the system (added as "not included in the report" until ticked). */
export function diaryDrafts(f: Facts, existing: string[]): { description: string; finding: string }[] {
  const out: { description: string; finding: string }[] = []
  const ds = debits(f)
  if (ds.length) {
    const dates = ds.map((t) => t.date).sort()
    out.push({ description: `Reviewed ${ds.length} debit transaction(s) selected on the case, between ${day(dates[0])} and ${day(dates.at(-1))}.`, finding: `AED ${fmt(sum(ds.map((t) => t.amount_aed)))} paid to ${uniq(ds.map((t) => t.beneficiary_name ?? '')).join(', ') || 'the beneficiary'}.` })
  }
  for (const b of fraudBeneficiaries(f)) {
    const t = ds.find((x) => x.beneficiary_account === b)!
    out.push({ description: `Identified the beneficiary account of the alerted transaction: ${b}${t.counterparty_bank ? ` (${t.counterparty_bank})` : ''}${t.beneficiary_name ? `, ${t.beneficiary_name}` : ''}.`, finding: 'Beneficiary recall / freeze to be confirmed with the beneficiary bank.' })
  }
  for (const p of recordedSteps(f.d)) out.push({ description: `Fraud Ops precautionary action: ${p.step} (${valuesOf(p)}).`, finding: '' })
  if (f.alert?.edd_response) out.push({ description: `EDD outcome from CRM (SR ${f.alert.edd_sr ?? '-'}).`, finding: f.alert.edd_response })
  if (f.alert?.fpi_response) out.push({ description: 'FP&I feedback given on the alert referral.', finding: f.alert.fpi_response })
  return out.filter((o) => !existing.includes(o.description))
}

// ---------- QA checks and draft comments ----------
export interface Check { label: string; status: 'ok' | 'warn' | 'info'; detail: string }
export interface QaInput {
  stage: Stage
  c: Record<string, any>
  d: Record<string, any>
  alert: Record<string, any> | null
  txnTotalAed: number
  txnCount: number
  missingMandatory: string[]
  routing: { rule: { id: string }; explanation: string; outcome: string } | null
  checklist: { done: number; total: number }
  diary: { total: number; inReport: number }
  evidence: number
  parties: { total: number; suspects: number }
  jointPending: string[]
  autoUnchecked: number
  /** Points the rules deliberately left for a person (e.g. alerted payment to a known merchant). */
  notes?: string[]
  cfg: AutofillConfig
}

export function qaChecks(q: QaInput): Check[] {
  const out: Check[] = []
  const C = (label: string, status: Check['status'], detail: string) => out.push({ label, status, detail })
  const fs = q.d.financialSummary ?? {}
  const typ = q.c.typology ?? q.alert?.typology ?? q.alert?.alert_type
  const expected = typ ? q.cfg.riskByTypology[typ]?.[0] : undefined
  const riskCheck = () => expected
    ? C('Risk class matches the alert typology', expected === q.c.risk_l1 ? 'ok' : 'warn', expected === q.c.risk_l1 ? `${q.c.risk_l1} / ${q.c.risk_l2}` : `Typology "${typ}" usually maps to ${expected}; case says ${q.c.risk_l1 ?? 'nothing'}`)
    : C('Risk classification', q.c.risk_l1 ? 'ok' : 'warn', q.c.risk_l1 ? `${q.c.risk_l1} / ${q.c.risk_l2}` : 'Not classified')
  const autoCheck = () => C('Auto-filled values checked by the previous stage', q.autoUnchecked ? 'warn' : 'ok', q.autoUnchecked ? `${q.autoUnchecked} auto-filled value(s) were accepted without "Mark as checked"` : 'All auto-filled values were checked or changed')

  if (q.stage === 'CHECKER') {
    C('Mandatory fields complete', q.missingMandatory.length ? 'warn' : 'ok', q.missingMandatory.length ? `Missing: ${q.missingMandatory.join(', ')}` : 'All mandatory fields filled')
    const lost = Number(fs.amountLost) || 0
    C('Transactions match the amount lost', q.txnCount === 0 ? 'warn' : Math.abs(q.txnTotalAed - lost) < 1 || lost === 0 ? 'ok' : 'warn',
      q.txnCount === 0 ? 'No transactions on the case' : `${q.txnCount} transaction(s), AED ${fmt(q.txnTotalAed)}; amount lost AED ${fmt(lost)}${Number(fs.amountSaved) ? `, saved AED ${fmt(Number(fs.amountSaved))}` : ''}`)
    riskCheck()
    C('Parties recorded', q.parties.total ? 'ok' : 'warn', `${q.parties.total} part(ies), ${q.parties.suspects} marked suspect`)
    for (const n of q.notes ?? []) C('Alerted payment beneficiary', 'warn', n)
    if (q.routing) C(`Routing on approval: rule ${q.routing.rule.id}`, 'info', q.routing.explanation)
    autoCheck()
  }
  if (q.stage === 'REVIEWER' || q.stage === 'APPROVER') {
    const errs = validateImpact(q.d.financialImpact ?? {})
    const fi = computeImpact(q.d.financialImpact ?? {})
    C('Financial impact validations', errs.length ? 'warn' : 'ok', errs.length ? errs.join('; ') : `Gross AED ${fmt(fi.gross)}, recovery AED ${fmt(fi.recovery)}, net AED ${fmt(fi.net ?? 0)}`)
    C('Checklist completed', q.checklist.total && q.checklist.done === q.checklist.total ? 'ok' : 'warn', `${q.checklist.done} of ${q.checklist.total} items completed`)
    C('Diary entries in the final report', q.diary.inReport ? 'ok' : 'warn', `${q.diary.inReport} of ${q.diary.total} entries included`)
    C('Evidence attached', q.evidence ? 'ok' : 'warn', `${q.evidence} item(s) in the evidence vault`)
    const rec = q.d.fpiRecommendation ?? {}
    C('Investigator recommendation', rec.category && rec.text ? 'ok' : 'warn', rec.category ? `${rec.category} / ${rec.type ?? '-'}${rec.strRequired ? ' · STR required' : ''}` : 'Missing')
    if (q.jointPending.length) C('Joint work finished', 'warn', `Still working: ${q.jointPending.join(', ')}`)
    riskCheck()
    autoCheck()
  }
  if (q.stage === 'HR_GOV') {
    C('Allegation recorded', q.d.whistleblower?.allegation ? 'ok' : 'warn', q.d.whistleblower?.allegation ? 'Present' : 'Missing')
    C('Parties recorded', q.parties.total ? 'ok' : 'warn', `${q.parties.total} part(ies), ${q.parties.suspects} marked suspect`)
    C('Diary entries', q.diary.total ? 'ok' : 'warn', `${q.diary.total} entr(ies)`)
    C('Outcome recorded', q.d.whistleblower?.hrOutcome ? 'ok' : 'warn', q.d.whistleblower?.hrOutcome ? q.d.whistleblower.hrOutcome : 'Enter the HR / Governance outcome')
  }
  return out
}

/** Pre-drafted comment for each workflow action (the person edits it before confirming). */
export function draftComments(q: QaInput, checks: Check[], actions: string[]): Record<string, string> {
  const fs = q.d.financialSummary ?? {}
  const fi = computeImpact(q.d.financialImpact ?? {})
  const rec = q.d.fpiRecommendation ?? {}
  const risk = [q.c.risk_l1, q.c.risk_l2].filter(Boolean).join(' / ') || 'unclassified'
  const issues = checks.filter((c) => c.status === 'warn').map((c) => `${c.label} (${c.detail})`)
  const todo = issues.length ? issues.join('; ') : '<what needs to change>'
  const lost = Number(fs.amountLost) || q.txnTotalAed
  const drafts: Record<string, string> = {
    submit: `All sections completed and cross-checked: ${q.txnCount} transaction(s), AED ${fmt(lost)} lost${Number(fs.amountSaved) ? `, AED ${fmt(Number(fs.amountSaved))} saved` : ''}; risk ${risk}; ${(q.d.precautions ?? []).length} precautionary action(s) recorded.`,
    checker_approve: `Verified case details, ${q.txnCount} transaction(s) (AED ${fmt(q.txnTotalAed)}) and risk classification ${risk}.${q.routing ? ` ${q.routing.explanation}` : ''}`,
    checker_return: `Please complete / correct: ${todo}.`,
    checker_reject: 'Rejected after checking: <reason this is not a fraud case>.',
    inv_submit: `Investigation complete: checklist ${q.checklist.done}/${q.checklist.total} done, ${q.diary.inReport} diary entr(ies) in the report, financial impact validated (gross AED ${fmt(fi.gross)}, net AED ${fmt(fi.net ?? 0)}). Recommendation: ${rec.category ?? '-'} / ${rec.type ?? '-'}${rec.strRequired ? ', STR required' : ''}.`,
    inv_return: 'Returned to Fraud Ops Maker: please complete <missing details>.',
    inv_approve_afs: `Advance Fee Scam approved: successful fraud AED ${fmt(fi.successful)}, net loss AED ${fmt(fi.net ?? 0)}.`,
    rev_approve_close: `Reviewed: findings supported by ${q.evidence} evidence item(s) and ${q.diary.inReport} diary entr(ies); financial impact validated (net loss AED ${fmt(fi.net ?? 0)}). Approved and closed.`,
    rev_send_approver: `Reviewed: findings supported by ${q.evidence} evidence item(s) and ${q.diary.inReport} diary entr(ies); net loss AED ${fmt(fi.net ?? 0)}. Sending to the Approver for sign-off.`,
    rev_return: `Please rework: ${todo}.`,
    app_approve: `Approved: net loss AED ${fmt(fi.net ?? 0)}, recovery AED ${fmt(fi.recovery)}. Final report to be issued.`,
    app_return: `Please rework: ${todo}.`,
    wb_route: 'Routing to HR / Governance to investigate the allegation.',
    wb_close: `Whistleblower investigation concluded: ${String(q.d.whistleblower?.hrOutcome || '<outcome>').replace(/\.\s*$/, '')}. ${q.parties.total} part(ies) reviewed, ${q.diary.total} diary entr(ies).`,
  }
  return Object.fromEntries(actions.filter((a) => drafts[a]).map((a) => [a, drafts[a]]))
}

/** Counts for the audit line written at each transition. */
export function autofillStats(meta: MetaMap, c: Record<string, any>, d: Record<string, any>) {
  let unchanged = 0, changed = 0, checked = 0, unchecked = 0
  for (const [path, m] of Object.entries(meta)) {
    const same = sameValue(readPath(c, d, path), m.value)
    if (!same) { changed++; continue }
    unchanged++
    if (m.checkedAt) checked++; else unchecked++
  }
  return { total: Object.keys(meta).length, unchanged, changed, checked, unchecked }
}
