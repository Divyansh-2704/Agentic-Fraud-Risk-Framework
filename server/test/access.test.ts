// Role-based sections: each person sees only the sections of their role (the admin sees everything), the server refuses
// the rest, and the alert and case lists show the newest first. Plus sign-in: password, signed tokens, admin view-as.
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { canOpen, type Section } from '../../shared/src/index.js'
import { createApp } from '../src/routes.js'
import { closeDb } from '../src/db.js'
import { getUser } from '../src/services/common.js'
import { seedAll } from '../src/seed.js'
import { DEFAULT_DEMO_PASSWORD, issueToken, readToken } from '../src/services/auth.js'

let baseUrl = ''
let server: ReturnType<ReturnType<typeof createApp>['listen']>
const status = async (user: string, path: string) => (await fetch(`${baseUrl}/api${path}`, { headers: { 'X-User': user } })).status
const json = async (user: string, path: string) => (await fetch(`${baseUrl}/api${path}`, { headers: { 'X-User': user } })).json()

beforeAll(async () => {
  await seedAll()
  server = createApp().listen(0)
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}, 300_000)
afterAll(async () => { server?.close(); await closeDb() })

const ALL: Section[] = ['alerts', 'prevention', 'cases', 'whistleblower', 'postClosure', 'dashboards', 'agents', 'config', 'activity', 'scenarios']
const sections = (id: string) => ALL.filter((s) => canOpen(getUser(id)!, s))

describe('who sees which section', () => {
  it('follows the agreed table', () => {
    expect(sections('u-aisha')).toEqual(['alerts', 'prevention', 'cases'])
    expect(sections('u-rashid')).toEqual(['cases', 'whistleblower', 'postClosure'])
    expect(sections('u-mariam')).toEqual(['cases', 'whistleblower', 'postClosure', 'dashboards', 'config'])
    expect(sections('u-daniel')).toEqual(['alerts', 'whistleblower'])
    expect(sections('u-sana')).toEqual(['alerts', 'whistleblower'])
    expect(sections('u-hassan')).toEqual(['alerts', 'prevention', 'cases', 'postClosure', 'dashboards', 'agents'])
    expect(sections('u-super')).toEqual(ALL)
  })

  it('the server refuses a section that is not part of the role', async () => {
    expect(await status('u-aisha', '/cases?type=WHISTLEBLOWER')).toBe(403)
    expect(await status('u-aisha', '/post-tasks')).toBe(403)
    expect(await status('u-aisha', '/config')).toBe(403)
    expect(await status('u-aisha', '/agents')).toBe(403)
    expect(await status('u-rashid', '/alerts')).toBe(403)
    expect(await status('u-daniel', '/post-tasks')).toBe(403)
    expect(await status('u-mariam', '/config')).toBe(200)
    expect(await status('u-hassan', '/agents')).toBe(200)
    expect(await status('u-super', '/post-tasks')).toBe(200)
  })

  it('HR sees only whistleblower cases in the case list, and Fraud Ops none', async () => {
    const hr = (await json('u-daniel', '/cases?scope=live')).rows
    expect(hr.length).toBeGreaterThan(0)
    expect(hr.every((c: any) => c.type === 'WHISTLEBLOWER')).toBe(true)
    expect((await json('u-aisha', '/cases?scope=live')).rows.some((c: any) => c.type === 'WHISTLEBLOWER')).toBe(false)
  })

  it('global search suggests no alerts to a role without the alert sections', async () => {
    expect((await json('u-rashid', '/search/suggest?q=ALT')).every((s: any) => s.kind !== 'Alert')).toBe(true)
  })
})

describe('newest on top', () => {
  it('alerts: prevention first, then the newest alert', async () => {
    const rows = (await json('u-hassan', '/alerts?scope=live')).rows
    const firstDetection = rows.findIndex((a: any) => a.category !== 'Prevention')
    expect(rows.slice(firstDetection).every((a: any) => a.category !== 'Prevention')).toBe(true)
    const det = rows.slice(firstDetection).map((a: any) => a.created_at)
    expect(det).toEqual([...det].sort().reverse())
  })
  it('cases: the newest case first', async () => {
    const at = (await json('u-hassan', '/cases?scope=live')).rows.map((c: any) => c.created_at)
    expect(at).toEqual([...at].sort().reverse())
  })
  it('the overdue filter keeps only overdue alerts, and its count matches', async () => {
    const all = await json('u-hassan', '/alerts?scope=live')
    const overdue = (await json('u-hassan', '/alerts?scope=live&overdue=1')).rows
    expect(overdue.length).toBe(all.kpis.overdue)
    expect(overdue.every((a: any) => a.overdue)).toBe(true)
  })
})

describe('sign-in', () => {
  const post = (path: string, body: unknown, token?: string) => fetch(`${baseUrl}/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })
  const getAs = (token: string, path: string) => fetch(`${baseUrl}/api${path}`, { headers: { Authorization: `Bearer ${token}` } })
  const login = async (userId: string) => (await (await post('/auth/login', { userId, password: DEFAULT_DEMO_PASSWORD })).json()).token as string

  it('lists who can sign in, without emails', async () => {
    const people = await (await fetch(`${baseUrl}/api/auth/users`)).json()
    expect(people.find((p: any) => p.id === 'u-mariam')).toEqual({ id: 'u-mariam', name: 'Mariam Qasim', roles: ['FPI_APPROVER', 'FPI_REVIEWER'] })
    expect(people.every((p: any) => !('email' in p))).toBe(true)
  })

  it('needs the right password, and the token then identifies the user', async () => {
    expect((await post('/auth/login', { userId: 'u-aisha', password: 'wrong' })).status).toBe(401)
    expect((await post('/auth/login', { userId: 'u-nobody', password: DEFAULT_DEMO_PASSWORD })).status).toBe(401)
    const token = await login('u-aisha')
    expect((await (await getAs(token, '/me')).json()).id).toBe('u-aisha')
    // The role rules apply to the signed-in user as before.
    expect((await getAs(token, '/post-tasks')).status).toBe(403)
  })

  it('refuses no token, a damaged token and a forged one', async () => {
    expect((await fetch(`${baseUrl}/api/me`)).status).toBe(401)
    const token = await login('u-aisha')
    expect((await getAs(token.slice(0, -2) + 'xx', '/me')).status).toBe(401)
    const forged = Buffer.from(JSON.stringify({ u: 'u-super', exp: Date.now() + 3600_000 })).toString('base64url') + '.' + token.split('.')[1]
    expect((await getAs(forged, '/me')).status).toBe(401)
    expect(readToken(issueToken('u-aisha'))?.u).toBe('u-aisha')
  })

  it('trusts the X-User header only in the automated tests', async () => {
    const before = process.env.VITEST
    delete process.env.VITEST
    try { expect(await status('u-super', '/me')).toBe(401) } finally { process.env.VITEST = before }
    expect(await status('u-super', '/me')).toBe(200)
  })

  it('lets only the System Administrator view as another user, and come back', async () => {
    const aisha = await login('u-aisha')
    expect((await post('/auth/view-as', { userId: 'u-mariam' }, aisha)).status).toBe(403)
    const admin = await login('u-super')
    const asMariam = (await (await post('/auth/view-as', { userId: 'u-mariam' }, admin)).json()).token
    expect((await (await getAs(asMariam, '/me')).json()).id).toBe('u-mariam')
    expect(readToken(asMariam)).toMatchObject({ u: 'u-mariam', by: 'u-super' })
    // While viewing as Mariam the admin can move on to someone else, or back to themselves.
    const asRashid = (await (await post('/auth/view-as', { userId: 'u-rashid' }, asMariam)).json()).token
    expect(readToken(asRashid)).toMatchObject({ u: 'u-rashid', by: 'u-super' })
    const back = (await (await post('/auth/view-as', { userId: 'u-super' }, asRashid)).json()).token
    expect(readToken(back)?.by).toBeUndefined()
    expect((await (await getAs(back, '/me')).json()).id).toBe('u-super')
  })
})
