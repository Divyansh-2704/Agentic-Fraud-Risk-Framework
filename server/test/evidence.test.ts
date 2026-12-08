// Removing a wrong evidence upload: only the uploader, only while the alert / case is open, never a system document.
// The row is kept (soft-removed), disappears from the lists and the removal is logged. Driven over HTTP like the UI.
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb, get, insert, nowIso, run } from '../src/db.js'
import { createApp } from '../src/routes.js'
import { seedAll } from '../src/seed.js'

let baseUrl = ''
let server: ReturnType<ReturnType<typeof createApp>['listen']>
const ALERT = 'ALT-TC-A01'
const B64 = Buffer.from('statement').toString('base64')

async function call(user: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${baseUrl}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-User': user }, body: body ? JSON.stringify(body) : undefined })
  return { status: res.status, data: (await res.json()) as any }
}
const ok = async (user: string, method: string, path: string, body?: unknown) => {
  const r = await call(user, method, path, body)
  if (r.status >= 400) throw new Error(`${method} ${path} as ${user} -> ${r.status}: ${r.data?.error}`)
  return r.data
}
const alertEvidence = async () => (await ok('u-aisha', 'GET', `/alerts/${ALERT}`)).evidence as any[]
const upload = (user: string, path: string, name: string) => ok(user, 'POST', path, { name, mime: 'text/plain', base64: B64, folder: 'Account statements' })

beforeAll(async () => {
  await seedAll()
  server = createApp().listen(0)
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await ok('u-aisha', 'POST', '/alerts/assign', { ids: [ALERT] })
}, 300_000)
afterAll(async () => { server?.close(); await closeDb() })

describe('removing evidence', () => {
  let wrong: any, right: any

  it('the uploader removes a wrong file from an open alert; it is hidden and logged', async () => {
    await upload('u-aisha', `/alerts/${ALERT}/evidence`, 'wrong-statement.txt')
    await upload('u-aisha', `/alerts/${ALERT}/evidence`, 'right-statement.txt')
    const list = await alertEvidence()
    wrong = list.find((e) => e.name === 'wrong-statement.txt')
    right = list.find((e) => e.name === 'right-statement.txt')
    expect(wrong.uploaded_by_name).toBe('Aisha Rahman')

    expect((await call('u-omar', 'POST', `/evidence/${wrong.id}/remove`, {})).status).toBe(403) // not the uploader
    await ok('u-aisha', 'POST', `/evidence/${wrong.id}/remove`, { reason: 'Wrong file selected' })

    const after = await alertEvidence()
    expect(after.map((e) => e.name)).toEqual(['right-statement.txt'])
    const row = await get('SELECT * FROM evidence WHERE id = ?', wrong.id) // kept for audit
    expect(row).toMatchObject({ removed_by: 'u-aisha', removed_reason: 'Wrong file selected' })
    const events = (await ok('u-aisha', 'GET', `/alerts/${ALERT}`)).events as any[]
    expect(events.find((e) => e.action === 'Evidence removed: wrong-statement.txt (Account statements)')).toMatchObject({ actor: 'u-aisha', comment: 'Wrong file selected' })
    expect((await call('u-aisha', 'POST', `/evidence/${wrong.id}/remove`, {})).status).toBe(404) // already removed
    expect((await call('u-aisha', 'POST', '/evidence/abc/remove', {})).status).toBe(404)
  })

  it('a closed alert keeps its evidence', async () => {
    await ok('u-aisha', 'POST', `/alerts/${ALERT}/act`, { kind: 'decide', decision: 'Confirmed Fraud', subClass: 'Scam-phishing', rationale: 'Customer confirms the transfers were induced.' })
    const r = await call('u-aisha', 'POST', `/evidence/${right.id}/remove`, {})
    expect(r.status).toBe(400)
    expect(r.data.error).toContain('closed')
  })

  it('on a case: removal goes to the audit trail; system documents and frozen cases are protected', async () => {
    const caseId = (await ok('u-aisha', 'POST', `/alerts/${ALERT}/case`)).caseId
    await upload('u-aisha', `/cases/${caseId}/evidence`, 'case-wrong.txt')
    const kase = await ok('u-aisha', 'GET', `/cases/${caseId}`)
    const item = kase.evidence.find((e: any) => e.name === 'case-wrong.txt')
    await ok('u-aisha', 'POST', `/evidence/${item.id}/remove`, {})
    const after = await ok('u-aisha', 'GET', `/cases/${caseId}`)
    expect(after.evidence.some((e: any) => e.name === 'case-wrong.txt')).toBe(false)
    expect(after.audit.some((a: any) => a.action === 'Evidence removed: case-wrong.txt (Account statements)' && a.actor === 'u-aisha')).toBe(true)

    await insert('evidence', { case_id: caseId, folder: 'Emails', name: 'Email - notice.eml', size: 0, mime: 'message/rfc822', path: null, source: 'System', uploaded_by: 'u-aisha', uploaded_at: nowIso() })
    const sysId = (await get('SELECT id FROM evidence WHERE case_id = ? AND name = ?', caseId, 'Email - notice.eml'))!.id
    expect((await call('u-aisha', 'POST', `/evidence/${sysId}/remove`, {})).status).toBe(400)

    await upload('u-aisha', `/cases/${caseId}/evidence`, 'late.txt')
    const late = (await ok('u-aisha', 'GET', `/cases/${caseId}`)).evidence.find((e: any) => e.name === 'late.txt')
    await run('UPDATE cases SET frozen = 1 WHERE id = ?', caseId)
    expect((await call('u-aisha', 'POST', `/evidence/${late.id}/remove`, {})).status).toBe(400)
  })
})
