// Identity checks on a case: is the face or signature in an uploaded document the same as on the customer's approved
// reference? Always 1:1 against that one customer; there is no search across customers.
//
// The comparison itself runs in vision-service/ (a separate, stateless container). It returns raw scores; this file owns
// the cut-offs, the access rules, the maker-checker on references, what is saved and the audit trail. Results only
// recommend: they count for nothing until a person confirms or corrects them.
import type { User } from '../../../shared/src/index.js'
import { all, get, getConfig, insert, json, loadFile, nowIso, saveFile, tx, update, type Row } from '../db.js'
import { addLog, audit, loadCase, requireEdit } from './cases.js'
import { bad, canSeeCase, forbidden, HttpError, notFound, userName } from './common.js'

export const IDENTITY_KINDS = ['face', 'signature'] as const
export type IdentityKind = (typeof IDENTITY_KINDS)[number]
export const IDENTITY_RESULTS = ['Match', 'No match', 'Unclear'] as const
export type IdentityResult = (typeof IDENTITY_RESULTS)[number]
export interface CutOffs { match: number; noMatch: number }
export type IdentityConfig = Record<IdentityKind, CutOffs>

/**
 * A score at or above `match` is a Match, below `noMatch` a No match, and Unclear in between.
 * Measured with vision-service/calibrate.py on public samples (error rates in README.md). The signature values are
 * provisional: the public sample holds no copied signatures, so "match" is set strictly (a careful copy of a name scored
 * 0.60) and must be re-measured on labelled samples before anyone relies on it.
 */
export const IDENTITY_DEFAULTS: IdentityConfig = { face: { match: 0.4, noMatch: 0.25 }, signature: { match: 0.65, noMatch: 0.45 } }
/** Approved + pending references per customer. The best score counts. */
export const MAX_REFERENCES: Record<IdentityKind, number> = { face: 1, signature: 5 }

export function identityConfig(): IdentityConfig {
  const v = getConfig<Partial<IdentityConfig> | null>('identityChecks', null) ?? {}
  return { face: { ...IDENTITY_DEFAULTS.face, ...v.face }, signature: { ...IDENTITY_DEFAULTS.signature, ...v.signature } }
}
/** Checks a configuration value before it is saved. */
export function cleanIdentityConfig(v: any): IdentityConfig {
  const one = (kind: IdentityKind): CutOffs => {
    const match = Number(v?.[kind]?.match ?? NaN), noMatch = Number(v?.[kind]?.noMatch ?? NaN)
    if (!(match > 0 && match <= 1 && noMatch >= 0 && noMatch <= 1)) throw bad(`The ${kind} cut-offs must be numbers between 0 and 1.`)
    if (noMatch > match) throw bad(`The ${kind} "No match" cut-off cannot be above the "Match" cut-off.`)
    return { match, noMatch }
  }
  return { face: one('face'), signature: one('signature') }
}
export const resultFor = (score: number | null, c: CutOffs): IdentityResult => (score === null ? 'Unclear' : score >= c.match ? 'Match' : score < c.noMatch ? 'No match' : 'Unclear')

// ---------------------------------------------------------------- vision service client
const visionBase = () => { const u = process.env.VISION_URL || 'http://127.0.0.1:5056/'; return u.endsWith('/') ? u : `${u}/` }
const visionHeaders = (): Record<string, string> => (process.env.VISION_SERVICE_TOKEN ? { 'X-Vision-Token': process.env.VISION_SERVICE_TOKEN } : {})
/** The whole request must stay under 4 MB (the service's own limit; Vercel stops at 4.5 MB). */
const MAX_TOTAL = 4 * 1024 * 1024 - 8 * 1024
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`

interface VisionReply {
  kind: string; engine: string; models: Record<string, string>; pages: number; pages_read: number; found: number
  references: { usable: boolean; flags: string[]; crop: string | null }[]
  detections: { page: number; box: number[]; confidence: number; flags: string[]; crop: string; scores: (number | null)[] }[]
}
async function compare(kind: IdentityKind, probe: Buffer, references: Buffer[]): Promise<VisionReply> {
  const total = probe.length + references.reduce((s, r) => s + r.length, 0)
  if (total > MAX_TOTAL) throw bad(`These files are too large to compare (${mb(total)} together, limit 4 MB). Upload a smaller scan or photo of the document.`)
  const form = new FormData()
  form.set('kind', kind)
  form.set('probe', new Blob([new Uint8Array(probe)]), 'probe')
  for (const r of references) form.append('references', new Blob([new Uint8Array(r)]), 'reference')
  let res: Response
  try {
    // Allows a cold start: the container may have to load its models first.
    res = await fetch(new URL('compare', visionBase()), { method: 'POST', headers: visionHeaders(), body: form, signal: AbortSignal.timeout(90_000) })
  } catch (e: any) {
    console.error('Vision service unreachable:', e?.cause?.code ?? e?.message ?? e)
    throw new HttpError(503, 'The face and signature service is not available right now. Nothing was saved; try again later.')
  }
  if (res.ok) return await res.json() as VisionReply
  const detail = String(((await res.json().catch(() => ({}))) as any)?.detail ?? '')
  // 400 / 413 / 415: the file itself is the problem, and the service says why. Anything else is a service fault.
  if ([400, 413, 415].includes(res.status) && detail) throw bad(detail)
  console.error(`Vision service returned ${res.status}`)
  throw new HttpError(503, 'The face and signature service could not run the comparison. Nothing was saved; try again later.')
}

export async function visionHealth() {
  try {
    const r = await fetch(new URL('health', visionBase()), { headers: visionHeaders(), signal: AbortSignal.timeout(20_000) }) // allows a cold start
    return r.ok ? { ok: true, ...(await r.json() as object) } : { ok: false, error: `HTTP ${r.status}` }
  } catch (e: any) { return { ok: false, error: String(e?.cause?.code ?? e?.message ?? e) } }
}

// ---------------------------------------------------------------- access
/** The case, when this user may see it and identity checks apply to it. */
async function openCase(u: User, caseId: string) {
  const c = await loadCase(caseId)
  if (!canSeeCase(u, c)) throw forbidden('Chinese wall: you cannot view this case.')
  if (c.type === 'WHISTLEBLOWER') throw bad('Identity checks are not available on whistleblower cases.')
  return c
}
async function customerCase(u: User, caseId: string) {
  const c = await openCase(u, caseId)
  if (!c.cif || !(await get('SELECT 1 AS x FROM customers WHERE cif = ?', c.cif))) throw bad('Set the customer (CIF) of this case first: a check compares with that customer\'s own reference.')
  return c
}
const kindOf = (k: unknown): IdentityKind => { if (!IDENTITY_KINDS.includes(k as any)) throw bad('Choose a face or a signature check.'); return k as IdentityKind }

// ---------------------------------------------------------------- overview (the section on the case page)
const FLAG_TEXT: Record<string, string> = {
  too_small: 'too small to compare reliably', blurred: 'blurred', low_contrast: 'too faint', no_ink: 'no ink found', whole_image: 'the whole picture was used', none_found: 'nothing found', several_found: 'more than one found',
}
export const flagText = (flags: string[]) => flags.filter((f) => f !== 'whole_image').map((f) => FLAG_TEXT[f] ?? f).join(', ')

const checkDto = (r: Row, names: Map<number, string>) => ({
  id: r.id, kind: r.kind, evidence_id: r.evidence_id, evidence_name: names.get(r.evidence_id) ?? 'Removed document', page: r.page, score: r.score, result: r.result, reason: r.reason,
  flags: json<string[]>(r.flags, []), cut_offs: json<CutOffs | null>(r.cut_offs, null), models: json(r.models, {}), run_by: r.run_by, run_by_name: userName(r.run_by), run_at: r.run_at,
  outcome: r.outcome, reviewer: r.reviewer, reviewer_name: userName(r.reviewer), reviewed_at: r.reviewed_at, comment: r.comment, in_diary: !!r.in_diary,
})
/** Documents of this case that can be checked: its own, plus those added to the alert it came from. */
const caseEvidence = (c: Row) => all('SELECT id, name, folder, mime, size, uploaded_at FROM evidence WHERE (case_id = ? OR (alert_id IS NOT NULL AND alert_id = ?)) AND removed_at IS NULL AND path IS NOT NULL ORDER BY id DESC', c.id, c.alert_id)
const checkable = (e: Row) => /^image\/(jpe?g|png|webp|bmp|tiff|gif)$/i.test(e.mime ?? '') || /pdf$/i.test(e.mime ?? '') || /\.(jpe?g|png|webp|bmp|tiff?|gif|pdf)$/i.test(e.name ?? '')

export async function identityOverview(u: User, caseId: string) {
  const c = await openCase(u, caseId)
  const refs = c.cif ? await all("SELECT * FROM customer_references WHERE cif = ? AND status <> 'Retired' ORDER BY kind, id", c.cif) : []
  const checks = await all('SELECT * FROM identity_checks WHERE case_id = ? AND cif = ? ORDER BY id DESC', caseId, c.cif)
  const names = new Map((await all('SELECT id, name FROM evidence WHERE case_id = ? OR (alert_id IS NOT NULL AND alert_id = ?)', c.id, c.alert_id)).map((e) => [e.id, e.name]))
  return {
    cif: c.cif, customer_name: c.customer_name,
    references: refs.map((r) => ({ id: r.id, kind: r.kind, status: r.status, uploaded_by: r.uploaded_by, uploaded_by_name: userName(r.uploaded_by), uploaded_at: r.uploaded_at, approved_by_name: userName(r.approved_by), approved_at: r.approved_at, consent_note: r.consent_note })),
    evidence: (await caseEvidence(c)).filter(checkable).map(({ mime: _m, ...e }) => e),
    checks: checks.map((r) => checkDto(r, names)),
    cut_offs: identityConfig(), max_references: MAX_REFERENCES,
  }
}

// ---------------------------------------------------------------- references (maker-checker)
export async function addReference(u: User, caseId: string, b: { kind?: string; base64?: string; mime?: string; consent_note?: string }) {
  const c = await customerCase(u, caseId); await requireEdit(u, c)
  const kind = kindOf(b.kind)
  const note = b.consent_note?.trim()
  if (!note) throw bad('Say where this reference comes from (for example: account opening form, original seen at branch).')
  const buf = Buffer.from(String(b.base64 ?? ''), 'base64')
  if (!buf.length) throw bad('Choose a picture.')
  // Room for a probe next to all the references in one 4 MB request.
  if (buf.length > 400 * 1024) throw bad('The reference picture is too large (limit 400 KB).')
  const live = await all("SELECT id FROM customer_references WHERE cif = ? AND kind = ? AND status <> 'Retired'", c.cif, kind)
  if (live.length >= MAX_REFERENCES[kind]) throw bad(`This customer already has ${live.length} ${kind} reference${live.length === 1 ? '' : 's'}. Retire one first.`)
  // Look at it before saving: exactly one clear face or signature, or it is no use as a reference.
  const r = await compare(kind, buf, [])
  if (r.found === 0) throw bad(`No ${kind} was found in this picture.`)
  if (r.found > 1) throw bad(`More than one ${kind} was found. Crop the picture to the customer's own.`)
  if (r.detections[0].flags.length) throw bad(`This picture cannot be used as a reference: ${flagText(r.detections[0].flags)}.`)
  const path = `ref-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return tx(async () => {
    await saveFile(path, buf)
    const row = await get<{ id: number }>('INSERT INTO customer_references (cif, kind, path, mime, status, uploaded_by, uploaded_at, consent_note) VALUES (?,?,?,?,?,?,?,?) RETURNING id',
      c.cif, kind, path, /^image\/(jpeg|png|webp)$/.test(b.mime ?? '') ? b.mime : 'image/jpeg', 'Pending', u.id, nowIso(), note)
    await audit(caseId, u.id, `Reference ${kind} added for approval`, c.status, c.status, note)
    return { id: row!.id }
  })
}
async function referenceOf(c: Row, id: number) {
  const r = Number.isInteger(id) ? await get('SELECT * FROM customer_references WHERE id = ? AND cif = ?', id, c.cif) : null
  if (!r) throw notFound('No such reference for this customer.')
  return r
}
export async function approveReference(u: User, caseId: string, id: number) {
  const c = await customerCase(u, caseId)
  if (c.frozen || c.disabled) throw bad('This case is closed or disabled.')
  const r = await referenceOf(c, id)
  if (r.status !== 'Pending') throw bad('This reference is not waiting for approval.')
  if (r.uploaded_by === u.id) throw forbidden('A second person must approve this reference: you added it.')
  await tx(async () => {
    await update('customer_references', 'id', id, { status: 'Approved', approved_by: u.id, approved_at: nowIso() })
    await audit(caseId, u.id, `Reference ${r.kind} approved`, c.status, c.status, null)
  })
  return { ok: true }
}
export async function retireReference(u: User, caseId: string, id: number, reason?: string) {
  const c = await customerCase(u, caseId)
  if (c.frozen || c.disabled) throw bad('This case is closed or disabled.')
  const r = await referenceOf(c, id)
  if (r.status === 'Retired') throw bad('This reference is already retired.')
  // Rejecting a pending one is the approver's job (or the uploader taking it back); retiring an approved one needs the case.
  if (r.status === 'Approved') await requireEdit(u, c)
  if (!reason?.trim()) throw bad('Give a reason.')
  await tx(async () => {
    await update('customer_references', 'id', id, { status: 'Retired', retired_by: u.id, retired_at: nowIso() })
    await audit(caseId, u.id, `Reference ${r.kind} ${r.status === 'Pending' ? 'rejected' : 'retired'}`, c.status, c.status, reason.trim())
  })
  return { ok: true }
}
export async function referenceImage(u: User, caseId: string, id: number) {
  const r = await referenceOf(await customerCase(u, caseId), id)
  const data = await loadFile(r.path)
  if (!data) throw notFound('File missing')
  return { data, mime: r.mime as string }
}

// ---------------------------------------------------------------- checks
interface Compared { c: Row; e: Row; kind: IdentityKind; refs: Row[]; reply: VisionReply }
async function compareEvidence(u: User, caseId: string, b: { kind?: string; evidence_id?: number }): Promise<Compared> {
  const c = await customerCase(u, caseId); await requireEdit(u, c)
  const kind = kindOf(b.kind)
  const e = (await caseEvidence(c)).find((x) => x.id === Number(b.evidence_id))
  if (!e) throw notFound('This document does not belong to the case.')
  if (!checkable(e)) throw bad('Only pictures and PDF files can be checked.')
  const refs = await all("SELECT * FROM customer_references WHERE cif = ? AND kind = ? AND status = 'Approved' ORDER BY id", c.cif, kind)
  if (!refs.length) throw bad(`This customer has no approved ${kind} reference yet.`)
  const file = await get('SELECT path FROM evidence WHERE id = ?', e.id)
  const probe = await loadFile(file!.path)
  const pictures = await Promise.all(refs.map((r) => loadFile(r.path)))
  if (!probe || pictures.some((p) => !p)) throw notFound('File missing')
  return { c, e, kind, refs, reply: await compare(kind, probe, pictures as Buffer[]) }
}

/**
 * Runs a check. One face or signature found: the result is saved. None: saved as Unclear with the reason.
 * Several: nothing is saved; they are all returned and the user says which one to compare (`pick`).
 */
export async function runCheck(u: User, caseId: string, b: { kind?: string; evidence_id?: number; pick?: number }) {
  const { c, e, kind, refs, reply } = await compareEvidence(u, caseId, b)
  if (reply.detections.length > 1 && b.pick === undefined) {
    return { choose: reply.detections.map((d, i) => ({ index: i, page: d.page, crop: d.crop, flags: d.flags })), found: reply.found }
  }
  const index = b.pick === undefined ? 0 : Number(b.pick)
  const d = reply.detections[index]
  if (b.pick !== undefined && !d) throw bad('Choose one of the items found.')

  const cut = identityConfig()[kind]
  const scores = (d?.scores ?? []).map((s, i) => ({ s, i })).filter((x): x is { s: number; i: number } => typeof x.s === 'number')
  const best = scores.sort((x, y) => y.s - x.s)[0]
  // A poor picture never gives a firm answer, whatever the score says.
  const refFlags = best ? (reply.references[best.i]?.flags ?? []).filter((f) => f !== 'whole_image') : []
  const flags = [...new Set([...(d?.flags ?? []), ...refFlags])]
  const reason = !d ? `No ${kind} was found in the document${reply.pages > reply.pages_read ? ` (first ${reply.pages_read} of ${reply.pages} pages read)` : ''}.`
    : !best ? `The ${kind} could not be compared${flags.length ? `: ${flagText(flags)}` : ': the reference is not usable'}.`
    : flags.length ? `Picture quality: ${flagText(flags)}.` : null
  const result: IdentityResult = reason ? 'Unclear' : resultFor(best!.s, cut)
  const ts = nowIso()
  const id = await tx(async () => {
    const row = await get<{ id: number }>(`INSERT INTO identity_checks (case_id, cif, evidence_id, reference_ids, kind, page, score, cut_offs, result, reason, flags, models, run_by, run_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, caseId, c.cif, e.id, JSON.stringify(refs.map((r) => r.id)), kind, d?.page ?? null, best?.s ?? null, JSON.stringify(cut), result, reason, JSON.stringify(flags), JSON.stringify(reply.models), u.id, ts)
    await audit(caseId, u.id, `Identity check (${kind}): ${result}, waiting for confirmation`, c.status, c.status, `${e.name}${reason ? `. ${reason}` : ''}`)
    return row!.id
  })
  return { id, result, reason, score: best?.s ?? null, crop: d?.crop ?? null, reference_crop: best ? reply.references[best.i]?.crop ?? null : null }
}

/** The same comparison again, for the pictures only (nothing is saved): crops are never stored. */
export async function checkPictures(u: User, caseId: string, id: number) {
  const c = await customerCase(u, caseId)
  const k = await checkOf(c, id)
  const file = await get('SELECT path FROM evidence WHERE id = ? AND removed_at IS NULL', k.evidence_id)
  const ids = json<number[]>(k.reference_ids, [])
  const refs = ids.length ? await all(`SELECT * FROM customer_references WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ...ids) : []
  const probe = file ? await loadFile(file.path) : null
  if (!probe) throw notFound('The document was removed.')
  const reply = await compare(k.kind, probe, (await Promise.all(refs.map((r) => loadFile(r.path)))).filter((b): b is Buffer => !!b))
  // The same picture and models give the same scores: the detection with the saved score is the one that was compared.
  const best = (d: VisionReply['detections'][number]) => Math.max(-1, ...d.scores.filter((s): s is number => s !== null))
  const d = reply.detections.find((x) => x.page === k.page && Math.abs(best(x) - (k.score ?? -1)) < 0.002)
  const i = d ? d.scores.indexOf(best(d)) : -1
  return { crop: d?.crop ?? null, reference_crop: reply.references[Math.max(0, i)]?.crop ?? null }
}

async function checkOf(c: Row, id: number) {
  const k = Number.isInteger(id) ? await get('SELECT * FROM identity_checks WHERE id = ? AND case_id = ? AND cif = ?', id, c.id, c.cif) : null
  if (!k) throw notFound('No such identity check on this case.')
  return k
}
/** A person confirms the result, or corrects it with a comment. Only then does it count (report, AI agent). */
export async function reviewCheck(u: User, caseId: string, id: number, b: { outcome?: string; comment?: string }) {
  const c = await customerCase(u, caseId); await requireEdit(u, c)
  const k = await checkOf(c, id)
  if (k.outcome) throw bad('This check is already confirmed. Run a new check if something changed.')
  if (!IDENTITY_RESULTS.includes(b.outcome as any)) throw bad('Choose Match, No match or Unclear.')
  const comment = b.comment?.trim() || null
  if (b.outcome !== k.result && !comment) throw bad('Explain why you are changing the result.')
  await tx(async () => {
    await update('identity_checks', 'id', id, { outcome: b.outcome, reviewer: u.id, reviewed_at: nowIso(), comment })
    await audit(caseId, u.id, `Identity check (${k.kind}) ${b.outcome === k.result ? `confirmed: ${b.outcome}` : `changed from ${k.result} to ${b.outcome}`}`, c.status, c.status, comment)
  })
  return { ok: true }
}
/** Copies a confirmed result into the case diary, from where it can go into the report like any other finding. */
export async function checkToDiary(u: User, caseId: string, id: number) {
  const c = await customerCase(u, caseId); await requireEdit(u, c)
  const k = await checkOf(c, id)
  if (!k.outcome) throw bad('Confirm the result first.')
  if (k.in_diary) throw bad('This check is already in the diary.')
  const e = await get('SELECT name FROM evidence WHERE id = ?', k.evidence_id)
  await tx(async () => {
    await addLog(u, caseId, {
      description: `Compared the ${k.kind} in "${e?.name ?? 'a document'}" with the customer's approved reference.`,
      finding: `${{ Match: `The ${k.kind} matches the reference`, 'No match': `The ${k.kind} does not match the reference`, Unclear: 'The comparison is unclear' }[k.outcome as IdentityResult]} (confirmed by ${userName(k.reviewer)}).${k.comment ? ` ${k.comment}` : ''}`,
      include_in_report: true,
    })
    await update('identity_checks', 'id', id, { in_diary: 1 })
  })
  return { ok: true }
}

// ---------------------------------------------------------------- AI agent
/** What the AI agent may know about a case's checks: the kind, the outcome a person confirmed and the date. Nothing else. */
export async function confirmedChecks(caseIds: string[]) {
  const out = new Map<string, { kind: string; outcome: string; date: string }[]>()
  if (!caseIds.length) return out
  for (const r of await all(`SELECT k.case_id, k.kind, k.outcome, k.reviewed_at FROM identity_checks k JOIN cases c ON c.id = k.case_id AND c.cif = k.cif WHERE k.outcome IS NOT NULL AND c.type <> 'WHISTLEBLOWER' AND k.case_id IN (${caseIds.map(() => '?').join(',')}) ORDER BY k.id`, ...caseIds)) {
    out.set(r.case_id, [...(out.get(r.case_id) ?? []), { kind: r.kind, outcome: r.outcome, date: String(r.reviewed_at).slice(0, 10) }])
  }
  return out
}
