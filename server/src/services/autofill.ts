// Rules-based auto-fill of a case, one stage at a time (button "Auto-fill this stage"). Gathers the facts the system
// already holds, applies the rules in workflow/autofill.ts to fields nobody has filled yet, records where every value
// came from (case data "autofill" map) so the UI can highlight it until a person edits it or marks it as checked.
// It never overwrites a value a person entered and never sends emails.
import type { User } from '../../../shared/src/index.js'
import { all, get, getConfig, insert, nowIso, run, tx, update, type Row } from '../db.js'
import {
  AUTOFILL_DEFAULTS, MANUAL_FIELDS, autofillNotes, autofillStats, diaryDrafts, isSystemValue, draftComments, fillable, fraudBeneficiaries, proposeInvestigator, proposeMaker, qaChecks, readPath, relatedTransactions, sameValue,
  type AutofillConfig, type Facts, type MetaMap, type Proposal, type QaInput, type Stage, type Txn,
} from '../workflow/autofill.js'
import { addTxnRow, audit, caseData, loadCase, requireEdit } from './cases.js'
import { bad } from './common.js'

export const autofillConfig = (): AutofillConfig => ({ ...AUTOFILL_DEFAULTS, ...getConfig<Partial<AutofillConfig>>('autofill', {}) })

const STAGE_BY_OWNER: Record<string, Stage> = { FO_MAKER: 'MAKER', FO_CHECKER: 'CHECKER', FPI_INVESTIGATOR: 'INVESTIGATOR', FPI_REVIEWER: 'REVIEWER', FPI_APPROVER: 'APPROVER', HR_GOV: 'HR_GOV' }
export const stageOf = (c: Row): Stage => (c.frozen ? 'NONE' : STAGE_BY_OWNER[c.owner] ?? 'NONE')
/** Stages with data to fill (the other stages get QA checks and draft comments). */
export const canAutofillStage = (c: Row) => c.type === 'STANDARD' && ['MAKER', 'INVESTIGATOR'].includes(stageOf(c))
export const ROW_TABLES = ['case_transactions', 'case_parties', 'activity_log'] as const

/** Everything the rules need, read from the database. */
export async function gatherFacts(c: Row): Promise<Facts> {
  const d = caseData(c)
  const alert = c.alert_id ? (await get('SELECT * FROM alerts WHERE id = ?', c.alert_id)) ?? null : null
  const customer = c.cif ? (await get('SELECT * FROM customers WHERE cif = ?', c.cif)) ?? null : null
  const rows = await all('SELECT ct.*, t.amount AS raw_amount, t.balance AS raw_balance FROM case_transactions ct LEFT JOIN transactions t ON t.id = ct.txn_id WHERE ct.case_id = ? ORDER BY ct.date, ct.id', c.id)
  const txns: Txn[] = rows.map((r) => ({
    txn_id: r.txn_id, date: r.date, amount_aed: Number(r.amount_aed) || 0, type: r.type, channel: r.channel, beneficiary_name: r.beneficiary_name,
    beneficiary_account: r.beneficiary_account, counterparty_bank: r.counterparty_bank, debit: r.raw_amount === null || r.raw_amount === undefined ? true : Number(r.raw_amount) < 0,
  }))
  // The account balance stored on a transaction is the balance after it (in AED): add the debit back, in AED.
  const firstDebit = rows.find((r) => r.raw_amount === null || Number(r.raw_amount) < 0)
  const balanceBefore = firstDebit && firstDebit.raw_balance !== null && firstDebit.raw_balance !== undefined
    ? Math.round((Number(firstDebit.raw_balance) + Number(firstDebit.amount_aed || 0)) * 100) / 100 : null
  // Prevention alerts count only when they are about a payment on this case (not the customer's unrelated incidents).
  const onCase = new Set(rows.map((r) => r.txn_id))
  const prev = c.cif ? (await all("SELECT id, txn_ref, txn_amount, decision, held, status FROM alerts WHERE cif = ? AND category = 'Prevention'", c.cif)).filter((a) => a.id === c.alert_id || onCase.has(a.txn_ref)) : []
  const blockedOrHeld = prev.filter((a) => a.id !== c.alert_id && (a.decision === 'Reject' || (a.held && a.status !== 'Closed')))
  const recovered = await get<{ t: number }>("SELECT COALESCE(SUM(amount), 0) AS t FROM recoveries WHERE case_id = ? AND status = 'Approved'", c.id)
  const reportable = getConfig<Record<string, { mis: boolean; oprisk: boolean }>>('reportableByCategory', {})[c.risk_l1 ?? ''] ?? null
  return {
    c, d, alert, customer, txns, balanceBefore,
    preventionSavedAed: Math.round(blockedOrHeld.reduce((s, a) => s + Number(a.txn_amount || 0), 0) * 100) / 100,
    preventedCount: prev.filter((a) => a.decision === 'Reject').length,
    recoveredAed: Number(recovered?.t ?? 0), reportable, cfg: autofillConfig(),
  }
}

const RISK_PATHS = ['fields.risk_l1', 'fields.risk_l2', 'fields.risk_title']
/** The fields each data-entry stage fills (and may take back). */
const STAGE_PATHS: Record<string, string[]> = {
  MAKER: ['fields.', 'details.', 'customer.', 'sourceDetails.', 'financialSummary.', 'mandatoryActions.', 'recommendation.'],
  INVESTIGATOR: ['investigation.', 'financialImpact.', 'fpiRecommendation.'],
}
/** What a taken-back value returns to: the value a new case starts with. */
const RESET_TO: Record<string, unknown> = { 'details.source': 'External', 'customer.customerRole': 'Victim', 'investigation.isFraud': true }

/** "Auto-fill this stage": fills what the rules can work out, keeps what people entered, adds flagged rows. */
export async function autofillCase(u: User, id: string) {
  const c0 = await loadCase(id)
  await requireEdit(u, c0)
  if (!canAutofillStage(c0)) throw bad('Nothing to auto-fill at this stage. Use the QA checks and the draft comments in the action dialogs.')
  const stage = stageOf(c0)
  const ts = nowIso()
  return tx(async () => {
    const rowsAdded = { transactions: 0, parties: 0, diary: 0 }
    const cfg = autofillConfig()
    // 1. Maker: related transactions to the same beneficiary as the alerted one.
    if (stage === 'MAKER' && c0.cif) {
      const alert = c0.alert_id ? await get('SELECT txn_ref FROM alerts WHERE id = ?', c0.alert_id) : null
      const alerted = alert?.txn_ref ? await get('SELECT * FROM transactions WHERE id = ?', alert.txn_ref) : null
      if (alerted) {
        const have = new Set((await all('SELECT txn_id FROM case_transactions WHERE case_id = ?', id)).map((r) => r.txn_id))
        const candidates = await all('SELECT * FROM transactions WHERE cif = ?', c0.cif)
        if (!have.has(alerted.id)) { await addTxnRow(id, alerted); await run('UPDATE case_transactions SET autofilled = 1 WHERE case_id = ? AND txn_id = ?', id, alerted.id); rowsAdded.transactions++ }
        for (const t of relatedTransactions(alerted, candidates, cfg.relatedTxnWindowDays, have)) {
          await addTxnRow(id, t)
          await run('UPDATE case_transactions SET autofilled = 1 WHERE case_id = ? AND txn_id = ?', id, t.id)
          rowsAdded.transactions++
        }
      }
    }
    const c = await loadCase(id)
    const f = await gatherFacts(c)
    const d = f.d
    const meta: MetaMap = { ...(d as any).autofill }

    // 2. Rows: the beneficiary of the alerted fraud payment as a suspect third party (Maker); diary drafts (Investigator).
    //    Other payees on the case (shops, utilities the person may have selected) are never added as suspects.
    if (stage === 'MAKER') {
      const refs = new Set((await all('SELECT ref FROM case_parties WHERE case_id = ?', id)).map((r) => r.ref))
      for (const acct of fraudBeneficiaries(f)) {
        if (refs.has(acct)) continue
        const t = f.txns.find((x) => x.beneficiary_account === acct)!
        await insert('case_parties', {
          case_id: id, kind: 'Third party', name: t.beneficiary_name ?? 'Beneficiary', ref: acct,
          details: JSON.stringify({ iban: acct, bankName: t.counterparty_bank ?? '' }), suspect: 1, blacklist: 0, added_by: 'system', autofilled: 1,
        })
        rowsAdded.parties++
      }
    }
    if (stage === 'INVESTIGATOR') {
      const existing = (await all('SELECT description FROM activity_log WHERE case_id = ?', id)).map((r) => r.description)
      for (const e of diaryDrafts(f, existing)) {
        await insert('activity_log', { case_id: id, checklist_id: null, date: ts.slice(0, 10), description: e.description, finding: e.finding, include_in_report: 0, actor: 'system', created_at: ts, autofilled: 1 })
        rowsAdded.diary++
      }
    }

    // 3. Fields.
    const proposals: Proposal[] = stage === 'MAKER' ? proposeMaker(f) : proposeInvestigator(f)
    const blocked = new Set<string>()
    // Risk L1 / L2 / title are filled together or not at all, so they always match each other.
    if (RISK_PATHS.some((p) => proposals.some((x) => x.path === p && !fillable(readPath(c, d, p), meta[p], p) && !sameValue(readPath(c, d, p), x.value)))) RISK_PATHS.forEach((p) => blocked.add(p))
    const cols: Row = {}
    const changes: { field: string; from: unknown; to: unknown }[] = []
    let filled = 0, kept = 0
    for (const p of proposals) {
      const current = readPath(c, d, p.path)
      // A value that already matches the rule (e.g. copied in when the case was created) is marked too, so it gets checked.
      if (blocked.has(p.path) || (!fillable(current, meta[p.path], p.path) && !sameValue(current, p.value) && !isSystemValue(f, p.path, current))) { kept++; continue }
      const prior = meta[p.path]
      const keepChecked = prior?.checkedAt && sameValue(prior.value, p.value)
      meta[p.path] = { value: p.value, source: p.source, at: ts, ...(keepChecked ? { checkedBy: prior!.checkedBy, checkedAt: prior!.checkedAt } : {}) }
      filled++
      if (sameValue(current, p.value)) continue
      if (p.path.startsWith('fields.')) cols[p.path.slice(7)] = p.value
      else { const [s, k] = p.path.split('.'); (d as any)[s] = { ...(d as any)[s], [k]: p.value } }
      changes.push({ field: p.path.replace(/^fields\./, ''), from: current ?? null, to: p.value })
    }
    // 4. Take back this stage's earlier auto values the rules no longer support (e.g. after a rule fix or a data change),
    //    and the auto-added rows they no longer justify, but only while nobody has changed or checked them.
    let withdrawn = 0
    const proposed = new Set(proposals.map((p) => p.path))
    for (const [path, m] of Object.entries(meta)) {
      if (proposed.has(path) || m.checkedAt || !STAGE_PATHS[stage].some((x) => path.startsWith(x))) continue
      const current = readPath(c, d, path)
      delete meta[path]
      if (!sameValue(current, m.value)) continue // changed by a person: theirs now
      const reset = RESET_TO[path] ?? (typeof m.value === 'boolean' ? false : typeof m.value === 'number' ? (path.startsWith('financialImpact.') ? null : 0) : path.startsWith('fields.') ? null : '')
      if (path.startsWith('fields.')) cols[path.slice(7)] = reset
      else { const [s, k] = path.split('.'); (d as any)[s] = { ...(d as any)[s], [k]: reset } }
      changes.push({ field: path.replace(/^fields\./, ''), from: current ?? null, to: reset })
      withdrawn++
    }
    if (stage === 'MAKER') {
      const keep = fraudBeneficiaries(f)
      withdrawn += (await run(`DELETE FROM case_parties WHERE case_id = ? AND autofilled = 1${keep.length ? ` AND ref NOT IN (${keep.map(() => '?').join(',')})` : ''}`, id, ...keep)).changes
    }
    if (stage === 'INVESTIGATOR') {
      const still = diaryDrafts(f, []).map((e) => e.description)
      withdrawn += (await run(`DELETE FROM activity_log WHERE case_id = ? AND autofilled = 1${still.length ? ` AND description NOT IN (${still.map(() => '?').join(',')})` : ''}`, id, ...still)).changes
    }
    ;(d as any).autofill = meta
    await update('cases', 'id', id, { ...cols, data: JSON.stringify(d), updated_at: ts })
    const rowsNote = [rowsAdded.transactions && `${rowsAdded.transactions} transaction(s)`, rowsAdded.parties && `${rowsAdded.parties} part(ies)`, rowsAdded.diary && `${rowsAdded.diary} diary draft(s)`].filter(Boolean).join(', ')
    await audit(id, u.id, `Auto-filled ${filled} field(s) (rules)`, c.status, c.status, [kept ? `${kept} field(s) kept as entered by a person` : '', rowsNote ? `Added ${rowsNote}` : '', withdrawn ? `Withdrew ${withdrawn} earlier auto value(s) / row(s) the rules no longer support` : ''].filter(Boolean).join('. ') || null, changes.length ? changes : undefined)
    return { stage, filled, kept, withdrawn, rows: rowsAdded, notes: autofillNotes(f), manual: MANUAL_FIELDS[stage as 'MAKER' | 'INVESTIGATOR'] }
  })
}

/** "Mark section as checked": the person confirms the auto-filled values (and rows) they reviewed. */
export async function markChecked(u: User, id: string, body: { paths?: string[]; rows?: string[] }) {
  const c = await loadCase(id)
  await requireEdit(u, c)
  const d = caseData(c) as any
  const meta: MetaMap = { ...d.autofill }
  const ts = nowIso()
  let n = 0
  for (const p of body.paths ?? []) {
    const m = meta[p]
    if (!m || m.checkedAt || !sameValue(readPath(c, d, p), m.value)) continue
    meta[p] = { ...m, checkedBy: u.id, checkedAt: ts }
    n++
  }
  let rows = 0
  await tx(async () => {
    for (const t of (body.rows ?? []).filter((x): x is (typeof ROW_TABLES)[number] => (ROW_TABLES as readonly string[]).includes(x))) {
      rows += (await run(`UPDATE ${t} SET autofilled = 2 WHERE case_id = ? AND autofilled = 1`, id)).changes
    }
    if (!n && !rows) return
    d.autofill = meta
    await update('cases', 'id', id, { data: JSON.stringify(d), updated_at: ts })
    await audit(id, u.id, 'Checked auto-filled values', c.status, c.status, `${n} field(s)${rows ? ` and ${rows} row(s)` : ''} confirmed`)
  })
  return { ok: true, fields: n, rows }
}

/** Unchecked auto-filled rows on the case (transactions, parties, diary). */
async function uncheckedRows(caseId: string) {
  let n = 0
  for (const t of ROW_TABLES) n += Number((await get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE case_id = ? AND autofilled = 1`, caseId))!.n)
  return n
}

/** Line written to the audit trail when a data-entry stage hands the case on. */
export async function autofillAuditLine(c: Row): Promise<string | null> {
  const d = caseData(c) as any
  const meta: MetaMap = d.autofill ?? {}
  if (!Object.keys(meta).length) return null
  const s = autofillStats(meta, c, d)
  const rows = await uncheckedRows(c.id)
  return `${s.unchanged} auto-filled value(s) accepted (${s.checked} marked checked, ${s.unchecked} not checked), ${s.changed} changed by the user${rows ? `; ${rows} auto-added row(s) not checked` : ''}.`
}

/** QA checks (reviewer stages) and draft comments for the actions the user can take now. */
export async function caseQa(c: Row, extras: Omit<QaInput, 'stage' | 'c' | 'd' | 'alert' | 'autoUnchecked' | 'cfg'>, actions: string[]) {
  const d = caseData(c) as any
  const stage = stageOf(c)
  const meta: MetaMap = d.autofill ?? {}
  const alert = c.alert_id ? (await get('SELECT id, typology, alert_type FROM alerts WHERE id = ?', c.alert_id)) ?? null : null
  const notes = stage === 'CHECKER' ? autofillNotes(await gatherFacts(c)) : []
  const q: QaInput = { ...extras, stage, c, d, alert, notes, autoUnchecked: autofillStats(meta, c, d).unchecked + (await uncheckedRows(c.id)), cfg: autofillConfig() }
  const checks = ['CHECKER', 'REVIEWER', 'APPROVER', 'HR_GOV'].includes(stage) ? qaChecks(q) : []
  return { stage, checks, drafts: draftComments(q, checks, actions), canAutofill: canAutofillStage(c) }
}
