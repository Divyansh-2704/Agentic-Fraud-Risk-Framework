// Identity checks on a case (services/identity.ts), over HTTP like the UI, against a mock of the vision service:
// references need a second person, checks stay with the case's own customer, results wait for a person, and nothing is
// saved when the service is down. Also covers who may add and open evidence.
import express from 'express'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { all, closeDb, get, getConfig, insert, nowIso, refreshCache, run, setConfig } from '../src/db.js'
import { createApp } from '../src/routes.js'
import { migrateConfig, seedAll } from '../src/seed.js'
import { buildContext } from '../src/services/ai.js'
import { IDENTITY_DEFAULTS, resultFor } from '../src/services/identity.js'

let base = '', server: Server, vision: Server
const CASE = 'FC-TC-D04', CIF = '8800404', OWNER = 'u-rashid', SECOND = 'u-khalid' // investigation assigned to Rashid
const PNG = Buffer.from('picture').toString('base64')

/** What the mock vision service answers next, and what it was sent. */
const det = (score: number | null, o: object = {}) => ({ page: 1, box: [0, 0, 9, 9], confidence: 0.9, flags: [] as string[], crop: 'data:image/jpeg;base64,AA==', scores: [score, score], ...o })
let reply: { status?: number; detections: any[]; refFlags?: string[]; pages?: number }
let sent: { token?: string; type?: string; bytes: number }[] = []

async function call(user: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-User': user }, body: body ? JSON.stringify(body) : undefined })
  return { status: res.status, data: (await res.json().catch(() => null)) as any }
}
const ok = async (user: string, method: string, path: string, body?: unknown) => {
  const r = await call(user, method, path, body)
  if (r.status >= 400) throw new Error(`${method} ${path} as ${user} -> ${r.status}: ${r.data?.error}`)
  return r.data
}
const view = (id = CASE, user = OWNER) => ok(user, 'GET', `/cases/${id}/identity`)
const docId = async (name: RegExp, id = CASE) => (await all('SELECT id, name FROM evidence WHERE case_id = ? ORDER BY id', id)).find((e) => name.test(e.name))!.id as number
const check = async (body: object = {}, user = OWNER, id = CASE) => call(user, 'POST', `/cases/${id}/identity/checks`, { kind: 'face', evidence_id: await docId(/Selfie from/, id), ...body })
const countChecks = async () => Number((await get('SELECT COUNT(*) AS n FROM identity_checks'))!.n)

beforeAll(async () => {
  const mock = express()
  mock.post('/compare', express.raw({ type: '*/*', limit: '10mb' }), (q, r) => {
    sent.push({ token: q.header('x-vision-token'), type: q.header('content-type'), bytes: q.body.length })
    if (reply.status) return void r.status(reply.status).json({ detail: 'The file is not a readable picture or PDF.' })
    r.json({ kind: 'face', engine: 'mock', models: { matcher: 'mock-1' }, pages: reply.pages ?? 1, pages_read: Math.min(5, reply.pages ?? 1), found: reply.detections.length, detections: reply.detections, references: [0, 1].map(() => ({ usable: true, flags: reply.refFlags ?? [], crop: 'data:image/jpeg;base64,BB==' })) })
  })
  mock.get('/health', (_q, r) => { r.json({ ok: true }) })
  vision = mock.listen(0)
  process.env.VISION_URL = `http://127.0.0.1:${(vision.address() as AddressInfo).port}`
  process.env.VISION_SERVICE_TOKEN = 'test-token'
  await seedAll()
  server = createApp().listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}, 300_000)
afterAll(async () => { server?.close(); vision?.close(); delete process.env.VISION_SERVICE_TOKEN; await closeDb() })
beforeEach(() => { reply = { detections: [det(0.8)] }; sent = [] })

describe('cut-offs', () => {
  it('two cut-offs with Unclear between them', () => {
    const c = { match: 0.4, noMatch: 0.25 }
    expect([0.4, 0.39, 0.25, 0.249, null].map((s) => resultFor(s, c))).toEqual(['Match', 'Unclear', 'Unclear', 'No match', 'Unclear'])
  })
  it('only sensible values can be saved, by the super user', async () => {
    const put = (user: string, value: unknown) => call(user, 'PUT', '/config/identityChecks', { value })
    expect((await put('u-super', { face: { match: 0.2, noMatch: 0.3 }, signature: { match: 0.6, noMatch: 0.4 } })).status).toBe(400)
    expect((await put('u-super', { face: { match: 'x', noMatch: 0.3 }, signature: { match: 0.6, noMatch: 0.4 } })).status).toBe(400)
    expect((await put('u-super', {})).status).toBe(400)
    expect((await put('u-mariam', IDENTITY_DEFAULTS)).status).toBe(403)
    expect((await put('u-super', IDENTITY_DEFAULTS)).status).toBe(200)
  })
  it('an older database gets the defaults, and keeps values already set', async () => {
    await run("DELETE FROM config WHERE key = 'identityChecks'"); await setConfig('configVersion', 5); await refreshCache()
    await migrateConfig()
    expect(getConfig('identityChecks')).toEqual(IDENTITY_DEFAULTS)
    expect(getConfig('configVersion')).toBe(6)
  })
})

describe('references', () => {
  const REFS = '/cases/FC-TC-E02/identity/references' // customer 8800502, no demo references; the case is with the reviewers
  const add = (user: string, id: string, body: object = {}) => call(user, 'POST', `/cases/${id}/identity/references`, { kind: 'face', base64: PNG, consent_note: 'Account opening form', ...body })

  it('needs a source note, one clear picture, and room', async () => {
    await run("UPDATE customer_references SET status = 'Retired' WHERE cif = ? AND kind = 'face'", CIF)
    expect((await add(OWNER, CASE, { consent_note: ' ' })).data.error).toContain('where this reference comes from')
    expect((await add(OWNER, CASE, { kind: 'voice' })).status).toBe(400)
    expect((await add(OWNER, CASE, { base64: Buffer.alloc(401 * 1024).toString('base64') })).data.error).toContain('too large')
    reply = { detections: [] }; expect((await add(OWNER, CASE)).data.error).toContain('No face was found')
    reply = { detections: [det(null), det(null)] }; expect((await add(OWNER, CASE)).data.error).toContain('More than one face')
    reply = { detections: [det(null, { flags: ['blurred'] })] }; expect((await add(OWNER, CASE)).data.error).toContain('blurred')
    expect((await view()).references.filter((r: any) => r.kind === 'face')).toEqual([])
  })
  it('only the person working on the case adds one, and somebody else approves it', async () => {
    expect((await add('u-priya', CASE)).status).toBe(403) // can see the case, does not work on it
    const { id } = (await add(OWNER, CASE)).data
    expect((await check()).data.error).toContain('no approved face reference') // pending does not count
    expect((await call(OWNER, 'POST', `/cases/${CASE}/identity/references/${id}/approve`)).status).toBe(403)
    expect((await add(OWNER, CASE)).data.error).toContain('already has 1')
    await ok(SECOND, 'POST', `/cases/${CASE}/identity/references/${id}/approve`)
    expect((await view()).references.find((r: any) => r.id === id)).toMatchObject({ status: 'Approved', approved_by_name: 'Khalid Suleiman' })
    const actions = (await all('SELECT action FROM audit_trail WHERE case_id = ?', CASE)).map((a) => a.action)
    expect(actions).toEqual(expect.arrayContaining(['Reference face added for approval', 'Reference face approved']))
  })
  it('at most five signatures', async () => {
    for (let i = 0; i < 3; i++) expect((await add(OWNER, CASE, { kind: 'signature' })).status).toBe(200) // 2 demo + 3
    expect((await add(OWNER, CASE, { kind: 'signature' })).data.error).toContain('already has 5')
  })
  it("another customer's reference cannot be reached through this case", async () => {
    const other = (await get("SELECT id FROM customer_references WHERE cif = '8800501' LIMIT 1"))!.id
    for (const [m, p] of [['GET', 'image'], ['POST', 'approve'], ['POST', 'retire']]) expect((await call(SECOND, m, `/cases/${CASE}/identity/references/${other}/${p}`, m === 'POST' ? { reason: 'x' } : undefined)).status).toBe(404)
    expect((await call(OWNER, 'POST', REFS, { kind: 'face', base64: PNG, consent_note: 'x' })).status).toBe(403) // not assigned
  })
})

describe('checks', () => {
  it('sends the document and the approved references, saves the result and waits for a person', async () => {
    const r = await check()
    expect(r.data).toMatchObject({ result: 'Match', score: 0.8, crop: expect.stringContaining('data:image'), reference_crop: expect.stringContaining('data:image') })
    expect(sent[0]).toMatchObject({ token: 'test-token', type: expect.stringContaining('multipart/form-data') })
    const row = (await get('SELECT * FROM identity_checks WHERE id = ?', r.data.id))!
    expect(row).toMatchObject({ case_id: CASE, cif: CIF, run_by: OWNER, outcome: null, result: 'Match' })
    expect(JSON.parse(row.cut_offs)).toEqual(IDENTITY_DEFAULTS.face)
    expect(JSON.stringify(row)).not.toContain('data:image') // pictures are not stored with the check
    expect((await ok(OWNER, 'GET', `/cases/${CASE}/identity/checks/${r.data.id}/pictures`)).crop).toContain('data:image')
  })
  it('No match, Unclear in the band, nothing found and poor quality', async () => {
    reply = { detections: [det(0.1)] }; expect((await check()).data.result).toBe('No match')
    reply = { detections: [det(0.3)] }; expect((await check()).data).toMatchObject({ result: 'Unclear', reason: null })
    reply = { detections: [], pages: 9 }; expect((await check()).data).toMatchObject({ result: 'Unclear', score: null, reason: 'No face was found in the document (first 5 of 9 pages read).' })
    reply = { detections: [det(0.9, { flags: ['blurred'] })] }; expect((await check()).data).toMatchObject({ result: 'Unclear', reason: 'Picture quality: blurred.' })
    reply = { detections: [det(0.9)], refFlags: ['too_small'] }; expect((await check()).data.result).toBe('Unclear')
    reply = { detections: [det(null)] }; expect((await check()).data.result).toBe('Unclear')
  })
  it('several found: nothing is saved until the user picks one', async () => {
    reply = { detections: [det(0.8), det(0.1, { page: 2 })] }
    const n = await countChecks()
    expect((await check()).data.choose).toHaveLength(2)
    expect(await countChecks()).toBe(n)
    expect((await check({ pick: 1 })).data).toMatchObject({ result: 'No match', score: 0.1 })
    expect((await check({ pick: 7 })).status).toBe(400)
  })
  it('service down, failing or refusing the file: a clear message and nothing saved', async () => {
    const n = await countChecks(), url = process.env.VISION_URL
    reply = { status: 415, detections: [] }; expect(await check()).toMatchObject({ status: 400, data: { error: expect.stringContaining('not a readable') } })
    reply = { status: 500, detections: [] }; expect((await check()).status).toBe(503)
    reply = { status: 401, detections: [] }; expect((await check()).status).toBe(503)
    process.env.VISION_URL = 'http://127.0.0.1:9/'
    const down = await check()
    expect(down.status).toBe(503); expect(down.data.error).toContain('not available')
    expect((await ok('u-super', 'GET', '/config/vision-status')).ok).toBe(false)
    process.env.VISION_URL = url
    expect(await countChecks()).toBe(n)
  })
  it('too large together: refused before anything is sent', async () => {
    await ok(OWNER, 'POST', `/cases/${CASE}/evidence`, { name: 'huge.jpg', mime: 'image/jpeg', base64: Buffer.alloc(4.2 * 1024 * 1024).toString('base64') })
    expect((await check({ evidence_id: await docId(/huge/) })).data.error).toContain('too large')
    expect(sent).toHaveLength(0)
  })
  it("only this case's own documents, and only pictures and PDFs", async () => {
    expect((await check({ evidence_id: await docId(/Selfie from/, 'FC-TC-E01') })).status).toBe(404)
    await ok(OWNER, 'POST', `/cases/${CASE}/evidence`, { name: 'notes.txt', mime: 'text/plain', base64: PNG })
    expect((await check({ evidence_id: await docId(/notes/) })).status).toBe(400)
    expect((await view()).evidence.some((e: any) => e.name === 'notes.txt')).toBe(false)
  })
  it('a second case customer change hides the old checks', async () => {
    const before = (await view()).checks.length
    expect(before).toBeGreaterThan(0)
    await run("UPDATE cases SET cif = '8800405' WHERE id = ?", CASE)
    expect((await view()).checks).toEqual([])
    await run('UPDATE cases SET cif = ? WHERE id = ?', CIF, CASE)
    expect((await view()).checks).toHaveLength(before)
  })
})

describe('review and diary', () => {
  it('confirm, or change with a reason; then add to the diary once', async () => {
    const a = (await check()).data.id, b = (await check()).data.id
    const review = (id: number, body: object, user = OWNER) => call(user, 'POST', `/cases/${CASE}/identity/checks/${id}/review`, body)
    const diary = (id: number) => call(OWNER, 'POST', `/cases/${CASE}/identity/checks/${id}/diary`)
    expect((await diary(a)).data.error).toContain('Confirm the result first')
    expect((await review(a, { outcome: 'Match' }, 'u-priya')).status).toBe(403)
    expect((await review(a, { outcome: 'Yes' })).status).toBe(400)
    expect((await review(a, { outcome: 'Match' })).status).toBe(200)
    expect((await review(a, { outcome: 'No match', comment: 'x' })).status).toBe(400) // settled
    expect((await review(b, { outcome: 'No match' })).data.error).toContain('Explain')
    expect((await review(b, { outcome: 'No match', comment: 'Different ear shape.' })).status).toBe(200)
    expect((await get('SELECT result, outcome, reviewer FROM identity_checks WHERE id = ?', b))).toEqual({ result: 'Match', outcome: 'No match', reviewer: OWNER })
    expect((await diary(b)).status).toBe(200)
    expect((await diary(b)).status).toBe(400)
    const log = (await ok(OWNER, 'GET', `/cases/${CASE}`)).activityLog.find((l: any) => l.description.includes('Compared the face'))
    expect(log).toMatchObject({ include_in_report: true, finding: 'The face does not match the reference (confirmed by Rashid Al Mansoori). Different ear shape.' })
    expect((await get("SELECT comment FROM audit_trail WHERE case_id = ? AND action = 'Identity check (face) changed from Match to No match'", CASE))!.comment).toBe('Different ear shape.')
  })
})

describe('AI agent', () => {
  it('sees only confirmed outcomes: no score, picture, pending check or whistleblower case', async () => {
    await run('DELETE FROM identity_checks')
    const alert = (await get('SELECT id FROM alerts LIMIT 1'))!.id
    await run('UPDATE alerts SET cif = ? WHERE id = ?', CIF, alert)
    const pending = (await check()).data.id
    const cases = async () => (await buildContext(alert)).customer_cases as any[]
    expect((await cases()).find((c) => c.case_id === CASE)).not.toHaveProperty('identity_checks')
    await ok(OWNER, 'POST', `/cases/${CASE}/identity/checks/${pending}/review`, { outcome: 'Match', comment: 'Secret remark' })
    const c = (await cases()).find((x) => x.case_id === CASE)
    expect(c.identity_checks).toEqual([{ kind: 'face', outcome: 'Match', date: nowIso().slice(0, 10) }])
    expect(JSON.stringify(c)).not.toMatch(/0\.8|data:image|Secret remark|score/)
    await run("UPDATE cases SET type = 'WHISTLEBLOWER' WHERE id = ?", CASE)
    expect(JSON.stringify(await cases())).not.toContain('identity_checks')
    await run("UPDATE cases SET type = 'STANDARD' WHERE id = ?", CASE)
  })
})

describe('access', () => {
  it('Chinese wall, whistleblower and frozen cases', async () => {
    expect((await call('u-priya', 'GET', '/cases/FC-TC-X01/identity')).status).toBe(403) // Digital entity
    expect((await call('u-rashid', 'GET', '/cases/WB-TC-E04/identity')).data.error).toContain('whistleblower')
    await run('UPDATE cases SET frozen = 1 WHERE id = ?', CASE)
    expect((await check()).status).toBe(400)
    expect((await call(SECOND, 'POST', `/cases/${CASE}/identity/references/1/approve`)).status).toBe(400)
    expect((await view()).checks.length).toBeGreaterThan(0) // still readable
    await run('UPDATE cases SET frozen = 0 WHERE id = ?', CASE)
  })
  it('evidence: only people who can see the alert or case may add or open it', async () => {
    await run("UPDATE alerts SET entity = 'Digital', case_id = NULL WHERE id = 'ALT-TC-A01'")
    const file = { name: 'a.txt', mime: 'text/plain', base64: PNG }
    expect((await call('u-priya', 'POST', '/alerts/ALT-TC-A01/evidence', file)).status).toBe(403)
    expect((await call('u-priya', 'POST', '/cases/FC-TC-X01/evidence', file)).status).toBe(403)
    expect((await call('u-aisha', 'POST', '/alerts/NOPE/evidence', file)).status).toBe(404)
    await ok('u-aisha', 'POST', '/alerts/ALT-TC-A01/evidence', file)
    const id = (await get("SELECT id FROM evidence WHERE alert_id = 'ALT-TC-A01' AND name = 'a.txt'"))!.id
    const open = (user: string) => fetch(`${base}/api/evidence/${id}/download`, { headers: { 'X-User': user } }).then((r) => r.status)
    expect(await open('u-priya')).toBe(403)
    expect(await open('u-aisha')).toBe(200)
  })
  it('deleting a draft case removes its checks', async () => {
    await insert('identity_checks', { case_id: 'FC-TC-C14', cif: '8800314', kind: 'face', result: 'Unclear', run_by: 'u-aisha', run_at: nowIso() })
    await ok('u-aisha', 'DELETE', '/cases/FC-TC-C14')
    expect(await get("SELECT 1 AS x FROM identity_checks WHERE case_id = 'FC-TC-C14'")).toBeUndefined()
  })
})
