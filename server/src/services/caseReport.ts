// "Send report": at the end of a step, whoever handed the case over sends the report of the steps done so far to the
// teams, colleagues and typed addresses they choose. The system drafts the email; the report is attached as two Word files
// (English and Arabic), the sent email is kept as a real .eml, and every address it went to is stored with its delivery result.
import type { Role, User } from '../../../shared/src/index.js'
import { all, get, loadFile, nowIso, run, saveFile, insert, tx, update, type Row } from '../db.js'
import { audit, getCaseFull } from './cases.js'
import { bad, canSeeCase, emailVisibleTo, forbidden, hasRole, listUsers, notFound, outboxFiles, REPORT_TEAMS, sendEmail, teamAddress, type OutboxFile } from './common.js'
import { buildEml } from './eml.js'
import { deliver, isDemoAddress, isEmail, mailSetup } from './mailer.js'
import { buildCaseReports, DOCX_MIME, REPORT_LANGS, reportFileName, reportKind, reportTime, reportTitle, type ReportLang } from './report.js'
import { lastHandover, type Handover } from '../workflow/steps.js'

export { REPORT_TEAMS }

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

/** Addresses this user typed by hand before, most recent first (suggested in the dialog). */
const recentTyped = async (u: User) => (await all<{ address: string }>(
  `SELECT r.address FROM email_recipients r JOIN outbox o ON o.id = r.outbox_id WHERE r.kind = 'typed' AND o.sent_by = ? GROUP BY r.address ORDER BY MAX(o.ts) DESC LIMIT 20`, u.id)).map((r) => r.address)

/** The drafted email for the step just completed, with the teams to choose from. Nothing is saved or sent. */
export async function reportEmailDraft(u: User, id: string) {
  const { full, c, handover } = await context(u, id)
  const kind = reportKind(c)
  const fi = full.data.financialImpact as Row
  const lines = [
    'Dear colleagues,', '',
    kind === 'interim'
      ? `Please find attached the interim report for case ${id}: one file in English and one in Arabic. It covers the steps completed so far.`
      : `Please find attached the ${kind === 'final' ? 'final' : 'closure'} report for case ${id}: one file in English and one in Arabic. The case is now closed.`,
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
    kind, subject: `${reportTitle(c)}: ${id}`, body: lines.join('\n'), attachments: REPORT_LANGS.map((l) => reportFileName(c, l)), whistleblower: isWb(c),
    teams: REPORT_TEAMS.map((t) => { const email = teamAddress(t.id); return { id: t.id, label: t.label, email, demo: isDemoAddress(email), restricted: isWb(c) && !t.whistleblower, suggested: suggested.includes(t.id) } }),
    people: reachablePeople(u, c).map((x) => ({ id: x.id, name: x.name, email: x.email, demo: isDemoAddress(x.email), role: x.roles.map(roleText).join(', ') })),
    recent: await recentTyped(u),
    delivery: mailSetup(),
  }
}

export interface SendReport { teams?: string[]; people?: string[]; emails?: string[]; subject?: string; body?: string; confirmConfidential?: boolean }
const list = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(String))] : [])
export const MAX_TYPED_EMAILS = 20
/** Addresses typed by hand: each must be a valid address; duplicates (any case) are dropped. */
function typedEmails(v: unknown): string[] {
  const out: string[] = []
  for (const raw of Array.isArray(v) ? v.map(String) : []) {
    const a = raw.trim().toLowerCase()
    if (!a) continue
    if (!isEmail(a)) throw bad(`"${raw.trim().slice(0, 80)}" is not a valid email address.`)
    if (!out.includes(a)) out.push(a)
  }
  if (out.length > MAX_TYPED_EMAILS) throw bad(`At most ${MAX_TYPED_EMAILS} addresses can be typed in by hand.`)
  return out
}

type Kind = 'team' | 'person' | 'typed' | 'cc'
interface Recipient { address: string; kind: Kind; label: string; status: 'pending' | 'demo' | 'off' }

/** The report files to attach: a closed case sends the final report kept in the vault; any other step a report of the case as it is now. */
async function reportFiles(full: any, kind: string) {
  const c = full.case
  if (kind === 'final') {
    const saved = await all("SELECT name, path FROM evidence WHERE case_id = ? AND folder = 'Final Report' AND source = 'System' AND removed_at IS NULL ORDER BY id DESC", c.id)
    const pick = await Promise.all(REPORT_LANGS.map(async (lang) => {
      const row = saved.find((e) => e.name === reportFileName(c, lang))
      const data = row?.path ? await loadFile(row.path) : null
      return data ? { lang, name: row!.name as string, data, path: row!.path as string } : null
    }))
    if (pick.every(Boolean)) return pick as { lang: ReportLang; name: string; data: Buffer; path?: string }[]
  }
  const built = await buildCaseReports(full)
  return REPORT_LANGS.map((lang) => ({ lang, name: reportFileName(c, lang), data: built[lang], path: undefined as string | undefined }))
}

export async function sendCaseReport(u: User, id: string, req: SendReport) {
  const { full, c } = await context(u, id)
  const teams = list(req.teams).map((t) => REPORT_TEAMS.find((x) => x.id === t) ?? (() => { throw bad(`Unknown team "${t}".`) })())
  const allowed = reachablePeople(u, c)
  const people = list(req.people).map((p) => allowed.find((x) => x.id === p) ?? (() => { throw bad('One of the selected people cannot open this case (Chinese wall).') })())
  const typed = typedEmails(req.emails)
  if (!teams.length && !people.length && !typed.length) throw bad('Choose at least one team, person or email address to send the report to.')
  const subject = String(req.subject ?? '').replace(/\s+/g, ' ').trim(), body = String(req.body ?? '').trim()
  if (!subject || !body) throw bad('The email needs a subject and a message.')
  if (subject.length > 250 || body.length > 10_000) throw bad('The subject (250) or message (10,000 characters) is too long.')
  // Whistleblower case: teams that cannot view it, and any address typed by hand, need the confidentiality confirmation.
  const restricted = isWb(c) ? teams.filter((t) => !t.whistleblower) : []
  const outside = isWb(c) ? typed : []
  if ((restricted.length || outside.length) && req.confirmConfidential !== true) {
    throw bad(`${[...restricted.map((t) => t.label), ...outside].join(', ')} cannot view whistleblower cases in the app. Confirm the confidentiality warning to send this report to them.`)
  }

  // Who gets it. Demo addresses are never delivered; real ones only when email delivery is set up.
  const setup = mailSetup()
  const recipients: Recipient[] = []
  const add = (address: string, kind: Kind, label: string) => {
    if (recipients.some((r) => r.address.toLowerCase() === address.toLowerCase())) return
    recipients.push({ address, kind, label, status: isDemoAddress(address) ? 'demo' : setup.on ? 'pending' : 'off' })
  }
  teams.forEach((t) => add(teamAddress(t.id), 'team', t.label))
  people.forEach((x) => add(x.email, 'person', x.name))
  typed.forEach((a) => add(a, 'typed', ''))
  add(u.email, 'cc', u.name)
  const to = recipients.filter((r) => r.kind !== 'cc').map((r) => r.address)
  // Copying the sender alone is pointless: their copy goes out only together with the email itself.
  if (!recipients.some((r) => r.kind !== 'cc' && r.status === 'pending')) recipients.filter((r) => r.kind === 'cc' && r.status === 'pending').forEach((r) => { r.status = 'off' })

  const kind = reportKind(c), ts = nowIso(), stamp = ts.replace(/[:.]/g, '-')
  const files = await reportFiles(full, kind)
  const eml = buildEml({ from: u.email, to, cc: [u.email], subject, body, date: ts, attachments: files.map((f) => ({ name: f.name, mime: DOCX_MIME, data: f.data })) })
  const emlName = `Email - ${reportFileName(c, 'en').replace(/ - English\.docx$/, '')}.eml`

  const outboxId = await tx(async () => {
    const keep = async (folder: string, file: string, mime: string, data: Buffer, ext: string) => {
      const p = `${id}-${folder.toLowerCase().replace(/\s+/g, '-')}-${stamp}-${Math.random().toString(36).slice(2, 8)}.${ext}`
      await saveFile(p, data)
      await insert('evidence', { case_id: id, folder, name: file, size: data.length, mime, path: p, source: 'System', uploaded_by: 'system', uploaded_at: ts })
      return p
    }
    const attached: OutboxFile[] = []
    for (const f of files) attached.push({ name: f.name, path: f.path ?? await keep('Step reports', f.name, DOCX_MIME, f.data, 'docx'), size: f.data.length })
    await keep('Emails', emlName, 'message/rfc822', eml, 'eml')
    const oid = await sendEmail({ to: to.join('; '), cc: u.email, subject, body, relatedType: 'case', relatedId: id, template: `${kind}_report`, attachments: attached })
    for (const r of recipients) await insert('email_recipients', { outbox_id: oid, address: r.address, kind: r.kind, label: r.label || null, status: r.status, error: null, message_id: null, updated_at: ts })
    if (kind === 'final') await update('cases', 'id', id, { report_email_at: ts })
    const names = [...teams.map((t) => t.label), ...people.map((x) => x.name), ...typed].join(', ')
    const warned = [...restricted.map((t) => t.label), ...outside]
    await audit(id, u.id, `${reportTitle(c)} sent by email`, c.status, c.status, `To: ${names}${warned.length ? `\nConfidentiality warning confirmed by ${u.name} for: ${warned.join(', ')} (cannot view whistleblower cases).` : ''}`)
    return oid
  })

  // Deliver only after the email is safely recorded. Each address keeps its own result.
  const pending = recipients.filter((r) => r.status === 'pending')
  const delivery = { sent: [] as string[], failed: [] as { address: string; error: string }[], demo: recipients.filter((r) => r.status === 'demo').map((r) => r.address), off: recipients.filter((r) => r.status === 'off').map((r) => r.address) }
  if (pending.length) {
    const real = (address: string) => (isDemoAddress(address) ? null : address)
    const result = await deliver({
      to: pending.filter((r) => r.kind !== 'cc').map((r) => r.address), cc: pending.filter((r) => r.kind === 'cc').map((r) => r.address),
      replyTo: real(u.email) ?? undefined, senderName: u.name, subject, body, attachments: files.map((f) => ({ name: f.name, data: f.data, mime: DOCX_MIME })),
    })
    const at = nowIso()
    for (const a of result.sent) await run("UPDATE email_recipients SET status = 'sent', message_id = ?, updated_at = ? WHERE outbox_id = ? AND address = ?", result.messageId, at, outboxId, a)
    for (const f of result.failed) await run("UPDATE email_recipients SET status = 'failed', error = ?, updated_at = ? WHERE outbox_id = ? AND address = ?", f.error, at, outboxId, f.address)
    delivery.sent = result.sent.filter((a) => pending.some((r) => r.address === a && r.kind !== 'cc'))
    delivery.failed = result.failed
    await audit(id, 'system', 'Report email delivery', c.status, c.status, [
      delivery.sent.length ? `Delivered to: ${delivery.sent.join(', ')}` : '',
      ...result.failed.map((f) => `Not delivered to ${f.address}: ${f.error}`),
    ].filter(Boolean).join('\n') || null)
  }
  return { ok: true, to, outboxId, delivery }
}

/** One file attached to an outbox email: for the people it was sent to, and for anyone who may open the case. */
export async function outboxAttachment(u: User, emailId: number, n = 0) {
  const m = Number.isInteger(emailId) ? await get('SELECT * FROM outbox WHERE id = ?', emailId) : undefined
  const f = m ? outboxFiles(m)[n] : undefined
  if (!m || !f) throw notFound('This email has no such attachment.')
  const c = m.related_type === 'case' ? await get('SELECT * FROM cases WHERE id = ?', m.related_id) : undefined
  if (!emailVisibleTo(u, m) && !(c && canSeeCase(u, c))) throw forbidden('Chinese wall: this email was not sent to you.')
  const data = await loadFile(f.path)
  if (!data) throw notFound('File missing')
  return { name: f.name, data }
}

/** The outbox as the user may see it: with the files attached (names only) and every address with its delivery result. */
export async function listOutbox(u: User) {
  const rows = await all('SELECT * FROM outbox ORDER BY ts DESC, id DESC LIMIT 1000')
  // Managers / super user see everything; others see mail sent to them or to their team mailbox.
  const mine = (hasRole(u, 'SUPER_USER', 'MANAGER') ? rows : rows.filter((r) => emailVisibleTo(u, r))).slice(0, 300)
  const ids = mine.map((m) => m.id)
  const rcpts = ids.length ? await all('SELECT outbox_id, address, kind, label, status, error, updated_at FROM email_recipients WHERE outbox_id = ANY(?::int[]) ORDER BY id', ids) : []
  return mine.map(({ attachments: _a, attachment_name: _n, attachment_path: _p, attachment_size: _s, ...m }) => ({
    ...m,
    attachments: outboxFiles({ attachments: _a, attachment_name: _n, attachment_path: _p, attachment_size: _s }).map((f) => ({ name: f.name, size: f.size })),
    recipients: rcpts.filter((r) => r.outbox_id === m.id).map(({ outbox_id: _o, ...r }) => r),
  }))
}
