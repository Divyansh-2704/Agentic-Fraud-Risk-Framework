// Employee activity (admin only): for one employee, every alert and case they worked on, a timeline of their own actions,
// the emails their actions sent, and the full audit trail of any of those records.
import { isClosedCase, ROLES, type User } from '../../../shared/src/index.js'
import { all, get, type Row } from '../db.js'
import { alertDto } from './alerts.js'
import { caseDto, casesWithTransactions } from './cases.js'
import { forbidden, getUser, hasRole, listUsers, notFound, userName } from './common.js'

export const requireAdmin = (u: User) => { if (!hasRole(u, 'SUPER_USER')) throw forbidden('Only a super user can see employee activity.') }

const OWNER_LABEL: Record<string, string> = {
  FO_MAKER: 'Fraud Ops Maker', FO_CHECKER: 'Fraud Ops Checker', FPI_INVESTIGATOR: 'FP&I Investigator', FPI_REVIEWER: 'FP&I Reviewer',
  FPI_APPROVER: 'FP&I Approver', HR_GOV: 'HR / Governance', NONE: 'Closed',
}
const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString() }
/** An emailed record with no recorded sender belongs to the employee who acted on the same record within this window. */
const EMAIL_MATCH_MS = 5_000

export type TimelineEntry = { ts: string; kind: 'Alert' | 'Case' | 'Diary'; ref: string; action: string; from_status: string | null; to_status: string | null; comment: string | null }

/** Every action one employee took: alert events, case audit entries and investigation diary entries (newest first). */
async function actionsOf(userId: string): Promise<TimelineEntry[]> {
  const [ae, at, dl] = await Promise.all([
    all('SELECT ts, alert_id AS ref, action, from_status, to_status, comment FROM alert_events WHERE actor = ?', userId),
    all('SELECT ts, case_id AS ref, action, from_status, to_status, comment FROM audit_trail WHERE actor = ?', userId),
    all('SELECT created_at AS ts, case_id AS ref, description, finding FROM activity_log WHERE actor = ?', userId),
  ])
  return [
    ...ae.map((r) => ({ ts: r.ts, kind: 'Alert' as const, ref: r.ref, action: r.action, from_status: r.from_status, to_status: r.to_status, comment: r.comment })),
    ...at.map((r) => ({ ts: r.ts, kind: 'Case' as const, ref: r.ref, action: r.action, from_status: r.from_status, to_status: r.to_status, comment: r.comment })),
    ...dl.filter((r) => r.ts).map((r) => ({ ts: r.ts, kind: 'Diary' as const, ref: r.ref, action: `Diary entry: ${r.description ?? ''}`.trim(), from_status: null, to_status: null, comment: r.finding ?? null })),
  ].sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))
}

/** Employee list for the picker, each with a workload summary. */
export async function listEmployees(u: User) {
  requireAdmin(u)
  const [alerts, cases, ae, at, dl] = await Promise.all([
    all('SELECT * FROM alerts'), all('SELECT * FROM cases'),
    all<{ actor: string; n: string; last: string }>('SELECT actor, COUNT(*) AS n, MAX(ts) AS last FROM alert_events GROUP BY actor'),
    all<{ actor: string; n: string; last: string }>('SELECT actor, COUNT(*) AS n, MAX(ts) AS last FROM audit_trail GROUP BY actor'),
    all<{ actor: string; n: string; last: string }>('SELECT actor, COUNT(*) AS n, MAX(created_at) AS last FROM activity_log GROUP BY actor'),
  ])
  const closedBy = await closedByMonth()
  const withTxns = await casesWithTransactions()
  const alertDtos = alerts.map(alertDto)
  const caseDtos = cases.map((c) => caseDto(c, withTxns))
  return listUsers().map((e) => {
    const counts = [ae, at, dl].map((rows) => rows.find((r) => r.actor === e.id))
    const openAlerts = alertDtos.filter((a) => a.assigned_to === e.id && a.status !== 'Closed')
    const openCases = caseDtos.filter((c) => c.assigned_to === e.id && !c.closed && !c.disabled)
    const decided = alertDtos.filter((a) => a.serviced_by === e.id && a.status === 'Closed')
    return {
      id: e.id, name: e.name, email: e.email, dept: e.dept, roles: e.roles, role_names: e.roles.map((r) => ROLES[r] ?? r),
      open_alerts: openAlerts.length, open_cases: openCases.length,
      overdue: openAlerts.filter((a) => a.overdue).length + openCases.filter((c) => c.overdue).length,
      closed_this_month: closedBy.get(e.id) ?? 0,
      avg_alert_tat_ms: decided.length ? Math.round(decided.reduce((s, a) => s + a.tat_ms, 0) / decided.length) : null,
      actions: counts.reduce((s, c) => s + Number(c?.n ?? 0), 0),
      last_activity: counts.map((c) => c?.last).filter(Boolean).sort().pop() ?? null,
    }
  })
}

/** Per employee: alerts and cases they moved to a closed status this calendar month. */
async function closedByMonth() {
  const since = monthStart()
  const rows = [
    ...await all<{ actor: string; ref: string }>("SELECT actor, alert_id AS ref FROM alert_events WHERE ts >= ? AND to_status = 'Closed' AND (from_status IS NULL OR from_status <> 'Closed')", since),
    ...(await all<{ actor: string; ref: string; to_status: string }>('SELECT actor, case_id AS ref, to_status FROM audit_trail WHERE ts >= ? AND to_status IS NOT NULL AND (from_status IS NULL OR from_status <> to_status)', since))
      .filter((r) => isClosedCase(r.to_status)),
  ]
  const per = new Map<string, Set<string>>()
  for (const r of rows) { if (!per.has(r.actor)) per.set(r.actor, new Set()); per.get(r.actor)!.add(r.ref) }
  return new Map([...per].map(([k, v]) => [k, v.size]))
}

const employee = (id: string) => { const e = getUser(id); if (!e) throw notFound('Unknown employee'); return e }

/** Every alert and case the employee is assigned to, decided, worked in a case role, or acted on. */
export async function employeeRecords(u: User, userId: string) {
  requireAdmin(u)
  const e = employee(userId)
  const acts = await actionsOf(e.id)
  const byRef = new Map<string, TimelineEntry[]>()
  for (const a of acts) { if (!byRef.has(a.ref)) byRef.set(a.ref, []); byRef.get(a.ref)!.push(a) }
  const alertIds = [...new Set(acts.filter((a) => a.kind === 'Alert').map((a) => a.ref))]
  const caseIds = [...new Set(acts.filter((a) => a.kind !== 'Alert').map((a) => a.ref))]
  const [alerts, cases, coInv] = await Promise.all([
    all('SELECT * FROM alerts WHERE assigned_to = ? OR serviced_by = ? OR id = ANY(?)', e.id, e.id, alertIds),
    all('SELECT * FROM cases WHERE assigned_to = ? OR created_by = ? OR maker_id = ? OR checker_id = ? OR investigator_id = ? OR reviewer_id = ? OR approver_id = ? OR id = ANY(?)',
      e.id, e.id, e.id, e.id, e.id, e.id, e.id, caseIds),
    all<{ case_id: string; stage: string; role: string }>('SELECT case_id, stage, role FROM case_investigators WHERE user_id = ?', e.id),
  ])
  const extra = coInv.map((r) => r.case_id).filter((id) => !cases.some((c) => c.id === id))
  if (extra.length) cases.push(...await all('SELECT * FROM cases WHERE id = ANY(?)', [...new Set(extra)]))
  const withTxns = await casesWithTransactions()
  const mine = (ref: string) => byRef.get(ref) ?? []
  const rows = [
    ...alerts.map(alertDto).map((a) => ({
      kind: 'Alert' as const, id: a.id, customer_name: a.customer_name, status: a.status, stage: a.status === 'Closed' ? 'Closed' : `Stage A · ${a.review_team ?? 'Fraud Ops'} queue`,
      assigned_name: a.assigned_name, priority: a.priority, created_at: a.created_at, closed: a.status === 'Closed', overdue: a.overdue,
      involvement: [a.assigned_to === e.id && a.status !== 'Closed' ? 'Assigned now' : null, a.serviced_by === e.id ? 'Decided' : null, mine(a.id).length ? 'Acted on' : null].filter(Boolean).join(', '),
      actions: mine(a.id).length, last_action: mine(a.id)[0]?.ts ?? null,
    })),
    ...cases.map((c) => caseDto(c, withTxns)).map((c) => {
      const roles = [['assigned_to', 'Assigned now'], ['created_by', 'Created'], ['maker_id', 'Maker'], ['checker_id', 'Checker'], ['investigator_id', 'Investigator'], ['reviewer_id', 'Reviewer'], ['approver_id', 'Approver']]
        .filter(([k]) => c[k] === e.id && !(k === 'assigned_to' && c.closed)).map(([, label]) => label)
      const co = coInv.filter((r) => r.case_id === c.id && r.role === 'Co').map((r) => `Co-investigator (${r.stage.toLowerCase()})`)
      return {
        kind: c.type === 'WHISTLEBLOWER' ? 'Whistleblower case' as const : 'Case' as const, id: c.id, customer_name: c.customer_name, status: c.status,
        stage: c.closed ? 'Closed' : `Stage B · ${OWNER_LABEL[c.owner] ?? c.owner}`, assigned_name: c.assigned_name, priority: c.priority, created_at: c.created_at,
        closed: c.closed, overdue: c.overdue, involvement: [...new Set([...roles, ...co, ...(mine(c.id).length ? ['Acted on'] : [])])].join(', '),
        actions: mine(c.id).length, last_action: mine(c.id)[0]?.ts ?? null,
      }
    }),
  ].sort((a, b) => String(b.last_action ?? b.created_at).localeCompare(String(a.last_action ?? a.created_at)))
  return { employee: { id: e.id, name: e.name, roles: e.roles.map((r) => ROLES[r] ?? r), dept: e.dept }, rows }
}

/** The employee's own actions, newest first; optional date range (YYYY-MM-DD, inclusive) and kind filter. */
export async function employeeTimeline(u: User, userId: string, f: { from?: string; to?: string; kind?: string } = {}) {
  requireAdmin(u)
  const e = employee(userId)
  return (await actionsOf(e.id)).filter((a) => (!f.from || a.ts >= f.from) && (!f.to || a.ts.slice(0, 10) <= f.to) && (!f.kind || a.kind === f.kind))
}

/** Emails sent as a result of the employee's actions. New emails record their sender; older ones are matched to the employee's action on the same record. */
export async function employeeEmails(u: User, userId: string) {
  requireAdmin(u)
  const e = employee(userId)
  const acts = await actionsOf(e.id)
  const refs = [...new Set(acts.map((a) => a.ref))]
  const rows = await all('SELECT id, ts, to_addr, cc, subject, body, related_type, related_id, template, sent_by FROM outbox WHERE sent_by = ? OR (sent_by IS NULL AND related_id = ANY(?)) ORDER BY ts DESC, id DESC', e.id, refs)
  const near = (m: Row) => acts.some((a) => a.ref === m.related_id && Math.abs(new Date(a.ts).getTime() - new Date(m.ts).getTime()) <= EMAIL_MATCH_MS)
  return rows.filter((m) => m.sent_by === e.id || near(m)).map((m) => ({ ...m, matched: m.sent_by === e.id ? 'recorded' : 'by time' }))
}

/** Full audit trail of one alert or case (every actor), so the admin can see the employee's steps in context. */
export async function recordTrail(u: User, kind: string, id: string) {
  requireAdmin(u)
  if (kind === 'alert') {
    const a = await get('SELECT id, customer_name, status FROM alerts WHERE id = ?', id)
    if (!a) throw notFound('Alert not found')
    const events = await all('SELECT ts, actor, action, from_status, to_status, comment FROM alert_events WHERE alert_id = ? ORDER BY ts, id', id)
    const emails = await all('SELECT ts, to_addr, subject, sent_by FROM outbox WHERE related_id = ? ORDER BY ts, id', id)
    return { kind: 'Alert', id, customer_name: a.customer_name, status: a.status, events: events.map(named), emails }
  }
  if (kind === 'case') {
    const c = await get('SELECT id, customer_name, status FROM cases WHERE id = ?', id)
    if (!c) throw notFound('Case not found')
    const [events, diary, emails] = await Promise.all([
      all('SELECT ts, actor, action, from_status, to_status, comment, changes FROM audit_trail WHERE case_id = ? ORDER BY ts, id', id),
      all('SELECT created_at AS ts, actor, description, finding FROM activity_log WHERE case_id = ? ORDER BY created_at, id', id),
      all('SELECT ts, to_addr, subject, sent_by FROM outbox WHERE related_id = ? ORDER BY ts, id', id),
    ])
    const merged: Row[] = [
      ...events.map((r) => ({ ...r, changes: r.changes ? true : false })),
      ...diary.filter((d) => d.ts).map((d) => ({ ts: d.ts, actor: d.actor, action: `Diary entry: ${d.description ?? ''}`.trim(), from_status: null, to_status: null, comment: d.finding ?? null, changes: false })),
    ].sort((a: Row, b: Row) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))
    return { kind: 'Case', id, customer_name: c.customer_name, status: c.status, events: merged.map(named), emails }
  }
  throw notFound('Unknown record type')
}
const named = (r: Row) => ({ ...r, actor_name: r.actor === 'system' ? 'System' : userName(r.actor) })

/** Everything for the Excel export: summary, records, timeline, emails, and the full trail of every record. */
export async function employeeExport(u: User, userId: string) {
  requireAdmin(u)
  const summary = (await listEmployees(u)).find((x) => x.id === userId)
  if (!summary) throw notFound('Unknown employee')
  const { rows } = await employeeRecords(u, userId)
  const [timeline, emails] = await Promise.all([employeeTimeline(u, userId), employeeEmails(u, userId)])
  const trails = []
  for (const r of rows) {
    const t = await recordTrail(u, r.kind === 'Alert' ? 'alert' : 'case', r.id)
    trails.push(...t.events.map((ev: Row) => ({ record: r.id, kind: r.kind, ...ev })))
  }
  return { summary, rows, timeline, emails, trails }
}
