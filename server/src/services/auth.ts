import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { User } from '../../../shared/src/index.js'
import { getUser, hasRole, HttpError } from './common.js'

/**
 * Demo sign-in. Every demo user signs in with the same password (DEMO_PASSWORD, default below), and gets a signed
 * session token that lasts 8 hours. The server trusts only that token, so nobody can become another user by changing
 * the browser. The System Administrator may "view as" any user: that token carries `by` (the admin) so they can come back.
 */
export const DEFAULT_DEMO_PASSWORD = 'Demo@2026'
export const SESSION_HOURS = 8

const sha = (s: string) => createHash('sha256').update(s).digest()
const password = () => process.env.DEMO_PASSWORD || DEFAULT_DEMO_PASSWORD
// AUTH_SECRET signs the tokens. Without it, a secret is derived from the database URL and the password: stable across
// server instances (Vercel), and unknown to anyone who has neither.
const secret = () => process.env.AUTH_SECRET || sha(`fcms-session|${process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? ''}|${password()}`).toString('hex')

export type Session = { u: string; by?: string; exp: number }

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url')
const sign = (body: string) => createHmac('sha256', secret()).update(body).digest()

export function issueToken(userId: string, by?: string): string {
  const s: Session = { u: userId, ...(by ? { by } : {}), exp: Date.now() + SESSION_HOURS * 3600_000 }
  const body = b64(JSON.stringify(s))
  return `${body}.${b64(sign(body))}`
}

/** The session in a token, or null when it is forged, damaged or expired. */
export function readToken(token: string): Session | null {
  const [body, mac] = token.split('.')
  if (!body || !mac) return null
  const given = Buffer.from(mac, 'base64url')
  const want = sign(body)
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Session
    return typeof s.u === 'string' && typeof s.exp === 'number' && s.exp > Date.now() ? s : null
  } catch { return null }
}

export function checkPassword(given: unknown): boolean {
  return typeof given === 'string' && timingSafeEqual(sha(given), sha(password()))
}

export function signIn(userId: unknown, pw: unknown): { token: string; user: User } {
  const user = typeof userId === 'string' ? getUser(userId) : undefined
  // One message for both cases, so the page does not reveal which part was wrong.
  if (!user || !checkPassword(pw)) throw new HttpError(401, 'The user or password is not right.')
  return { token: issueToken(user.id), user }
}

/** System Administrator only: a token for another user that remembers the admin, so they can switch back. */
export function viewAs(me: User, session: Session | null, targetId: unknown): { token: string; user: User } {
  const admin = session?.by ? getUser(session.by) : me
  if (!admin || !hasRole(admin, 'SUPER_USER')) throw new HttpError(403, 'Only the System Administrator can view as another user.')
  const user = typeof targetId === 'string' ? getUser(targetId) : undefined
  if (!user) throw new HttpError(404, 'User not found.')
  return { token: issueToken(user.id, user.id === admin.id ? undefined : admin.id), user }
}

/** The automated tests call the API with an X-User header instead of signing in; nothing else may. */
export const allowUserHeader = () => !!process.env.VITEST || process.env.ALLOW_X_USER === '1'
