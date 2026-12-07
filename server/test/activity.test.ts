// Employee activity (super user only): employee list with workload, one employee's alerts and cases, their timeline,
// the emails their actions sent, and a record's full audit trail. Driven over HTTP like the UI.
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb } from '../src/db.js'
import { createApp } from '../src/routes.js'
import { seedAll } from '../src/seed.js'

let baseUrl = ''
let server: ReturnType<ReturnType<typeof createApp>['listen']>
const ALERT = 'ALT-TC-A01'
let caseId = ''

async function call(user: string, method: string, path: string, body?: unknown) {
  const res = await fetch(`${baseUrl}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-User': user }, body: body ? JSON.stringify(body) : undefined })
  return { status: res.status, data: (await res.json()) as any }
}
const ok = async (user: string, method: string, path: string, body?: unknown) => {
  const r = await call(user, method, path, body)
  if (r.status >= 400) throw new Error(`${method} ${path} as ${user} -> ${r.status}: ${r.data?.error}`)
  return r.data
}

beforeAll(async () => {
  await seedAll()
  server = createApp().listen(0)
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  // Aisha works one alert end to end: pick up, send a pre-populated email, decide Confirmed Fraud, create the case.
  await ok('u-aisha', 'POST', '/alerts/assign', { ids: [ALERT] })
  await ok('u-aisha', 'POST', `/alerts/${ALERT}/email`, { template: 'edd_sr_bu' })
  await ok('u-aisha', 'POST', `/alerts/${ALERT}/act`, { kind: 'decide', decision: 'Confirmed Fraud', subClass: 'Scam-phishing', rationale: 'Customer confirms the transfers were induced.' })
  caseId = (await ok('u-aisha', 'POST', `/alerts/${ALERT}/case`)).caseId
}, 300_000)
afterAll(async () => { server?.close(); await closeDb() })

describe('employee activity', () => {
  it('is refused to everyone except the super user', async () => {
    for (const user of ['u-aisha', 'u-hassan', 'u-mariam']) {
      for (const path of ['/admin/employees', '/admin/employees/u-aisha/records', '/admin/employees/u-aisha/timeline', '/admin/employees/u-aisha/emails', '/admin/employees/u-aisha/export', `/admin/trail/alert/${ALERT}`]) {
        const r = await call(user, 'GET', path)
        expect(r.status, `${user} ${path}`).toBe(403)
      }
    }
  })

  it('lists every employee with a workload summary', async () => {
    const list = await ok('u-super', 'GET', '/admin/employees')
    expect(list.map((e: any) => e.id)).toEqual(expect.arrayContaining(['u-aisha', 'u-omar', 'u-rashid', 'u-super']))
    const aisha = list.find((e: any) => e.id === 'u-aisha')
    expect(aisha.role_names).toContain('Fraud Ops Maker')
    expect(aisha.actions).toBeGreaterThanOrEqual(4)
    expect(aisha.closed_this_month).toBeGreaterThanOrEqual(1) // she closed ALT-TC-A01 with her decision
    expect(aisha.open_cases).toBeGreaterThanOrEqual(1) // the new case sits with her as Maker
    expect(aisha.last_activity).toBeTruthy()
  })

  it("shows the employee's alerts and cases with their part in each", async () => {
    const { employee, rows } = await ok('u-super', 'GET', '/admin/employees/u-aisha/records')
    expect(employee.name).toBe('Aisha Rahman')
    const alert = rows.find((r: any) => r.id === ALERT)
    expect(alert).toMatchObject({ kind: 'Alert', closed: true, stage: 'Closed' })
    expect(alert.involvement).toContain('Decided')
    expect(alert.actions).toBeGreaterThanOrEqual(3)
    const kase = rows.find((r: any) => r.id === caseId)
    expect(kase.kind).toBe('Case')
    expect(kase.stage).toBe('Stage B · Fraud Ops Maker')
    expect(kase.involvement).toContain('Created')
    // Someone who never touched it does not see it in their list.
    const other = await ok('u-super', 'GET', '/admin/employees/u-mariam/records')
    expect(other.rows.find((r: any) => r.id === ALERT)).toBeUndefined()
  })

  it('timeline: newest first, with type and date filters', async () => {
    const all = await ok('u-super', 'GET', '/admin/employees/u-aisha/timeline')
    expect(all.length).toBeGreaterThan(0)
    expect([...all].sort((a: any, b: any) => b.ts.localeCompare(a.ts)).map((x: any) => x.ts)).toEqual(all.map((x: any) => x.ts))
    expect(all.some((x: any) => x.ref === ALERT && x.action.startsWith('Email sent'))).toBe(true)
    const cases = await ok('u-super', 'GET', '/admin/employees/u-aisha/timeline?kind=Case')
    expect(cases.length).toBeGreaterThan(0)
    expect(cases.every((x: any) => x.kind === 'Case')).toBe(true)
    expect(cases.some((x: any) => x.ref === caseId)).toBe(true)
    expect(await ok('u-super', 'GET', '/admin/employees/u-aisha/timeline?from=2999-01-01')).toEqual([])
    const today = new Date().toISOString().slice(0, 10)
    expect((await ok('u-super', 'GET', `/admin/employees/u-aisha/timeline?from=${today}&to=${today}`)).some((x: any) => x.ref === ALERT)).toBe(true)
  })

  it('emails: the ones her actions sent, with the sender recorded', async () => {
    const mails = await ok('u-super', 'GET', '/admin/employees/u-aisha/emails')
    const sent = mails.find((m: any) => m.related_id === ALERT && m.template === 'edd_sr_bu')
    expect(sent).toMatchObject({ sent_by: 'u-aisha', matched: 'recorded' })
    expect(mails.some((m: any) => m.related_id === caseId)).toBe(true) // "case created" notification
    expect((await ok('u-super', 'GET', '/admin/employees/u-mariam/emails')).find((m: any) => m.related_id === ALERT)).toBeUndefined()
  })

  it('full audit trail of a record, every actor named', async () => {
    const t = await ok('u-super', 'GET', `/admin/trail/alert/${ALERT}`)
    expect(t.kind).toBe('Alert')
    expect(t.events.some((e: any) => e.actor === 'u-aisha' && e.actor_name === 'Aisha Rahman')).toBe(true)
    expect(t.emails.length).toBeGreaterThan(0)
    const c = await ok('u-super', 'GET', `/admin/trail/case/${caseId}`)
    expect(c.kind).toBe('Case')
    expect(c.events.length).toBeGreaterThan(0)
    expect((await call('u-super', 'GET', '/admin/trail/alert/NOPE')).status).toBe(404)
    expect((await call('u-super', 'GET', '/admin/trail/other/x')).status).toBe(404)
    expect((await call('u-super', 'GET', '/admin/employees/u-nobody/records')).status).toBe(404)
  })

  it('export bundles summary, records, timeline, emails and every audit trail', async () => {
    const x = await ok('u-super', 'GET', '/admin/employees/u-aisha/export')
    expect(x.summary.id).toBe('u-aisha')
    expect(x.rows.length).toBeGreaterThan(0)
    expect(x.timeline.length).toBeGreaterThan(0)
    expect(x.trails.some((t: any) => t.record === ALERT && t.actor === 'u-aisha')).toBe(true)
    expect(x.trails.some((t: any) => t.record === caseId)).toBe(true)
  })
})
