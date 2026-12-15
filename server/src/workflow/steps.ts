// Where a case stands: which steps are done (and by whom), and who made the last hand-over.
// Pure functions over the case row and its audit trail (newest first, as getCaseFull returns it).
import type { CaseAction } from '../../../shared/src/index.js'
import { isClosedCase } from '../../../shared/src/index.js'

type Row = Record<string, any>
const lastIndex = (rows: Row[], match: (a: Row) => boolean) => { for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i])) return i; return -1 }

/** What the audit trail records for each workflow action. */
export const ACTION_AUDIT: Record<CaseAction, string> = {
  submit: 'Submitted to FO Checker', checker_approve: 'Checker approved', checker_reject: 'Checker rejected', checker_return: 'Returned to Maker',
  inv_return: 'Investigator returned to Maker', inv_approve_afs: 'Investigator approved Advance Fee Scam', inv_submit: 'Submitted to Reviewer',
  rev_return: 'Reviewer returned to Investigator', rev_approve_close: 'Reviewer approved and closed', rev_send_approver: 'Sent to Approver',
  app_return: 'Approver returned for rework', app_approve: 'Approver approved', wb_route: 'Routed to HR / Governance', wb_close: 'Whistleblower case closed', reopen: 'Case re-opened',
}
const HANDOVERS = new Set(Object.values(ACTION_AUDIT))

export interface Handover { action: string; actor: string; actor_name: string; ts: string; comment: string | null }
/**
 * The last hand-over of the case from one desk to the next (or to closure). Whoever made it may send the step's report.
 * A case that was raised for another team (e.g. by FP&I for Fraud Ops) is handed over by its creation.
 */
export function lastHandover(c: Row, audit: Row[]): Handover | null {
  const r = audit.find((a) => HANDOVERS.has(a.action)) ?? (c.type === 'STANDARD' && c.assigned_to !== c.created_by ? audit.find((a) => a.action === 'Case created') : undefined)
  return r ? { action: r.action, actor: r.actor, actor_name: r.actor_name ?? r.actor, ts: r.ts, comment: r.comment ?? null } : null
}

export type StepState = 'Completed' | 'In progress' | 'Waiting to be picked up' | 'Not started' | 'Not required'
export interface CaseStep { step: string; state: StepState; by: string | null; at: string | null }

const STANDARD: { step: string; done: CaseAction[] }[] = [
  { step: 'Fraud Ops Maker: case prepared', done: ['submit'] },
  { step: 'Fraud Ops Checker: case checked', done: ['checker_approve', 'checker_reject'] },
  { step: 'FP&I Investigator: investigation', done: ['inv_submit', 'inv_approve_afs'] },
  { step: 'FP&I Reviewer: review', done: ['rev_send_approver', 'rev_approve_close'] },
  { step: 'FP&I Approver: approval', done: ['app_approve'] },
]
const WHISTLEBLOWER: typeof STANDARD = [
  { step: 'FP&I: case created and routed', done: ['wb_route'] },
  { step: 'HR / Governance: investigation', done: ['wb_close'] },
]
const DESKS = ['FO_MAKER', 'FO_CHECKER', 'FPI_INVESTIGATOR', 'FPI_REVIEWER', 'FPI_APPROVER']

/** Every step of the case with its state. A step returned for rework counts as open again until it is completed again. */
export function caseSteps(c: Row, audit: Row[]): CaseStep[] {
  const defs = c.type === 'WHISTLEBLOWER' ? WHISTLEBLOWER : STANDARD
  const closed = isClosedCase(c.status)
  const current = closed ? defs.length : c.type === 'WHISTLEBLOWER' ? (c.status === 'Draft' ? 0 : 1) : Math.max(0, DESKS.indexOf(c.owner))
  const trail = [...audit].reverse() // oldest first
  const reopened = lastIndex(trail, (a) => a.action === ACTION_AUDIT.reopen)
  let after = -1 // a step only counts if it was completed after the step before it (rework loops, re-opened cases)
  const steps = defs.map(({ step, done }, i): CaseStep => {
    if (i > current) return { step, state: 'Not started', by: null, at: null }
    if (i === current) return { step, state: c.assigned_to ? 'In progress' : 'Waiting to be picked up', by: c.assigned_name ?? null, at: null }
    const labels = done.map((a) => ACTION_AUDIT[a])
    const at = lastIndex(trail, (a) => labels.includes(a.action))
    if (at <= after || (c.type === 'STANDARD' && i >= 2 && at < reopened)) return { step, state: 'Not required', by: null, at: null }
    after = at
    return { step, state: 'Completed', by: trail[at].actor_name ?? trail[at].actor, at: trail[at].ts }
  })
  if (closed) steps.push({ step: 'Case closed', state: 'Completed', by: null, at: c.closed_at ?? null })
  return steps
}
