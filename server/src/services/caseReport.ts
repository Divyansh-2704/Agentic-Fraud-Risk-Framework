// "Send report": at the end of a step, whoever handed the case over sends the report of the steps done so far to the
// teams they choose. The system drafts the email; the Word report is attached and the sent email is kept as a real .eml.
import type { Role, User } from '../../../shared/src/index.js'
import { get, loadFile, nowIso, saveFile, insert, tx, update, type Row } from '../db.js'
import { audit, getCaseFull, loadCase } from './cases.js'
import { bad, canSeeCase, emailVisibleTo, forbidden, hasRole, listUsers, MAILBOX, notFound, sendEmail } from './common.js'
import { buildEml } from './eml.js'
import { buildCaseReport, DOCX_MIME, reportFileName, reportKind, reportTime, reportTitle } from './report.js'
import { lastHandover, type Handover } from '../workflow/steps.js'

/** Teams a report can be sent to. `whistleblower`: the team may see whistleblower cases; any other team needs a confirmed warning. */
export const REPORT_TEAMS = [
  { id: 'FRAUD_OPS', label: 'Fraud Operations', email: MAILBOX.FRAUD_OPS, whistleblower: false },
  { id: 'FPI', label: 'FP&I', email: MAILBOX.FPI, whistleblower: true },
  { id: 'HR_GOV', label: 'HR / Governance', email: MAILBOX.HR_GOV, whistleblower: true },
  { id: 'BUSINESS', label: 'Business unit', email: 'business.unit@auronova.example', whistleblower: false },
  { id: 'COMPLIANCE', label: 'Compliance', email: 'compliance@auronova.example', whistleblower: false },
  { id: 'OP_RISK', label: 'Op Risk', email: 'op.risk@auronova.example', whistleblower: false },
] as const

const isWb = (c: Row) => c.type === 'WHISTLEBLOWER'
const ownerTeam = (owner: string) => (owner.startsWith('FPI_') ? 'FPI' : owner === 'HR_GOV' ? 'HR_GOV' : 'FRAUD_OPS')
function suggestedTeams(c: Row): string[] {
  if (reportKind(c) === 'final') return isWb(c) ? ['FPI', 'HR_GOV'] : ['FPI', 'FRAUD_OPS', 'BUSINESS']
  return [isWb(c) && c.status === 'Draft' ? 'FPI' : ownerTeam(c.owner)]
}

/** Why this user cannot send the report now (null = they can). */
export function sendBlockedReason(u: User, c: Row, handover: Handover | null): string | null {
  if (c.disabled) return 'Case is disabled.'
  if (!handover) return 'The report can be sent once the first step is completed and the case is handed over.'
  if (handover.actor !== u.id && !hasRole(u, 'SUPER_USER')) return `Only ${handover.actor_name}, who completed the last step, can send its report.`
  return null
}

async function context(u: User, id: string) {
  const full = await getCaseFull(u, id) // applies the Chinese wall
  const handover = lastHandover(full.case, full.audit)
  const blocked = sendBlockedReason(u, full.case, handover)
  if (blocked) throw forbidden(blocked)
  return { full, c: full.case as Row, handover: handover! }
}
/** Colleagues who can be added by name: only people who may open this case in the app. */
const reachablePeople = (u: User, c: Row) => listUsers().filter((x) => x.id !== u.id && canSeeCase(x, c))

const ROLE_TEXT: Partial<Record<Role, string>> = { SUPER_USER: 'Administrator', HR: 'HR', GOVERNANCE: 'Governance', MANAGER: 'Manager' }
const roleText = (r: Role) => ROLE_TEXT[r] ?? r.replace('FO_', 'Fraud Ops ').replace('FPI_', 'FP&I ').replace(/([A-Z])([A-Z]+)$/, (_, a, b) => a + b.toLowerCase())

/** The drafted email for the step just completed, with the teams to choose from. Nothing is saved or sent. */
export async function reportEmailDraft(u: User, id: string) {
  const { full, c, handover } = await context(u, id)
  const kind = reportKind(c)
  const fi = full.data.financialImpact as Row
  const lines = [
    'Dear colleagues,', '',
    kind === 'interim'
      ? `Please find attached the interim report for case ${id}, in English and Arabic. It covers the steps completed so far.`
      : `Please find attached the ${kind === 'final' ? 'final' : 'closure'} report for case ${id}, in English and Arabic. The case is now closed.`,
    '',
    // Email text is readable in the outbox without opening the case, so a whistleblower email carries no case details.
    ...(isWb(c) ? ['CONFIDENTIAL: whistleblower case. Do not forward this email or discuss it outside the people addressed.'] : [
      `Customer: ${c.customer_name ?? 'Not provided'}${c.cif ? ` (CIF ${c.cif})` : ''}`,
      `Risk category: ${[c.risk_l1, c.risk_l2].filter(Boolean).join(' / ') || 'Not provided'}`,
      ...(fi.gross !== null && fi.gross !== undefined ? [`Net loss: AED ${Number(fi.net ?? 0).toLocaleString('en-US')}`] : []),
    ]),
    `Last step: ${handover.action} by ${handover.actor_name}, ${reportTime(handover.ts)}`,
    `Current status: ${c.status}`,
    ...(!isWb(c) && handover.comment ? [`Comment: ${handover.comment.split('\n')[0]}`] : []),
    '', 'Regards,', u.name,
  ]
  const suggested = suggestedTeams(c)
  return {
    kind, subject: `${reportTitle(c)}: ${id}`, body: lines.join('\n'), attachment: reportFileName(c), whistleblower: isWb(c),
    teams: REPORT_TEAMS.map((t) => ({ id: t.id, label: t.label, email: t.email, restricted: isWb(c) && !t.whistleblower, suggested: suggested.includes(t.id) })),
    people: reachablePeople(u, c).map((x) => ({ id: x.id, name: x.name, email: x.email, role: x.roles.map(roleText).join(', ') })),
  }
}

export interface SendReport { teams?: string[]; people?: string[]; subject?: string; body?: string; confirmConfidential?: boolean }
const list = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(String))] : [])

export async function sendCaseReport(u: User, id: string, req: SendReport) {
  const { full, c } = await context(u, id)
  const teams = list(req.teams).map((t) => REPORT_TEAMS.find((x) => x.id === t) ?? (() => { throw bad(`Unknown team "${t}".`) })())
  const allowed = reachablePeople(u, c)
  const people = list(req.people).map((p) => allowed.find((x) => x.id === p) ?? (() => { throw bad('One of the selected people cannot open this case (Chinese wall).') })())
  if (!teams.length && !people.length) throw bad('Choose at least one team or person to send the report to.')
  const subject = String(req.subject ?? '').replace(/\s+/g, ' ').trim(), body = String(req.body ?? '').trim()
  if (!subject || !body) throw bad('The email needs a subject and a message.')
  if (subject.length > 250 || body.length > 10_000) throw bad('The subject (250) or message (10,000 characters) is too long.')
  const restricted = isWb(c) ? teams.filter((t) => !t.whistleblower) : []
  if (restricted.length && req.confirmConfidential !== true) throw bad(`${restricted.map((t) => t.label).join(', ')} cannot view whistleblower cases. Confirm the confidentiality warning to send this report to them.`)

  const kind = reportKind(c), ts = nowIso(), stamp = ts.replace(/[:.]/g, '-')
  const name = reportFileName(c)
  // A closed case sends exactly the final report kept in the vault; any other step gets a report of the case as it is now.
  const saved = kind === 'final' ? await get("SELECT path FROM evidence WHERE case_id = ? AND folder = 'Final Report' AND source = 'System' ORDER BY id DESC LIMIT 1", id) : undefined
  const savedFile = saved?.path ? await loadFile(saved.path) : null
  const report = savedFile ?? await buildCaseReport(full)
  const to = [...teams.map((t) => t.email), ...people.map((x) => x.email)]
  const eml = buildEml({ from: u.email, to, cc: [u.email], subject, body, date: ts, attachment: { name, mime: DOCX_MIME, data: report } })

  await tx(async () => {
    let path = savedFile ? saved!.path as string : ''
    const keep = async (folder: string, file: string, mime: string, data: Buffer, ext: string) => {
      const p = `${id}-${folder.toLowerCase().replace(/\s+/g, '-')}-${stamp}-${Math.random().toString(36).slice(2, 8)}.${ext}`
      await saveFile(p, data)
      await insert('evidence', { case_id: id, folder, name: file, size: data.length, mime, path: p, source: 'System', uploaded_by: 'system', uploaded_at: ts })
      return p
    }
    if (!path) path = await keep('Step reports', name, DOCX_MIME, report, 'docx')
    await keep('Emails', `Email - ${name.replace(/\.docx$/, '')}.eml`, 'message/rfc822', eml, 'eml')
    await sendEmail({ to: to.join('; '), cc: u.email, subject, body, relatedType: 'case', relatedId: id, template: `${kind}_report`, attachment: { name, path, size: report.length } })
    if (kind === 'final') await update('cases', 'id', id, { report_email_at: ts })
    const names = [...teams.map((t) => t.label), ...people.map((x) => x.name)].join(', ')
    await audit(id, u.id, `${reportTitle(c)} sent by email`, c.status, c.status, `To: ${names}${restricted.length ? `\nConfidentiality warning confirmed by ${u.name} for: ${restricted.map((t) => t.label).join(', ')} (cannot view whistleblower cases).` : ''}`)
  })
  return { ok: true, to }
}

/** The file attached to an outbox email: for the people it was sent to, and for anyone who may open the case. */
export async function outboxAttachment(u: User, emailId: number) {
  const m = Number.isInteger(emailId) ? await get('SELECT * FROM outbox WHERE id = ?', emailId) : undefined
  if (!m?.attachment_path) throw notFound('This email has no attachment.')
  const c = m.related_type === 'case' ? await get('SELECT * FROM cases WHERE id = ?', m.related_id) : undefined
  if (!emailVisibleTo(u, m) && !(c && canSeeCase(u, c))) throw forbidden('Chinese wall: this email was not sent to you.')
  const data = await loadFile(m.attachment_path)
  if (!data) throw notFound('File missing')
  return { name: m.attachment_name as string, data }
}
