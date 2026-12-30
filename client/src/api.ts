import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useToast } from './components/ui'

// The sign-in lasts for this browser tab only (sessionStorage), so two tabs can be signed in as two people.
const SESSION_KEY = 'fcms.session'
export type Session = { token: string; u: string; by?: string; exp: number }
export const SIGNED_OUT_EVENT = 'fcms-signed-out'

export function getSession(): Session | null {
  try {
    const token = sessionStorage.getItem(SESSION_KEY)
    if (!token) return null
    const s = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))) as Omit<Session, 'token'>
    return s.exp > Date.now() ? { token, ...s } : null
  } catch { return null }
}
export function setSessionToken(token: string) {
  try { sessionStorage.setItem(SESSION_KEY, token) } catch { /* storage off: the sign-in lasts until reload */ }
}
/** Signs out of this tab; `reason` is shown on the sign-in page (for example when the session has ended). */
export function signOut(reason?: string) {
  try { sessionStorage.removeItem(SESSION_KEY) } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: reason }))
}
export const getUserId = () => getSession()?.u ?? ''
const authHeader = (): Record<string, string> => { const s = getSession(); return s ? { Authorization: `Bearer ${s.token}` } : {} }

export class ApiError extends Error { constructor(public status: number, message: string) { super(message) } }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  })
  const isJson = res.headers.get('content-type')?.includes('json')
  const data = isJson ? await res.json() : await res.text()
  if (res.status === 401 && !path.startsWith('/auth/login')) signOut((data as any)?.error)
  if (!res.ok) throw new ApiError(res.status, (data as any)?.error ?? `Request failed (${res.status})`)
  // A business refusal (e.g. CRM rejects the EDD SR) comes back as HTTP 200 with "refused": shown as an error, without a console error.
  if (data && typeof data === 'object' && typeof (data as any).refused === 'string') throw new ApiError(200, (data as any).refused)
  return data as T
}

/** A protected file as a temporary browser URL (release it with URL.revokeObjectURL). */
export async function fileUrl(path: string) {
  const res = await fetch(`/api${path}`, { headers: authHeader() })
  if (!res.ok) throw new ApiError(res.status, 'Could not load the picture')
  return URL.createObjectURL(await res.blob())
}

export async function download(path: string, filename: string) {
  const res = await fetch(`/api${path}`, { headers: authHeader() })
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new ApiError(res.status, d.error ?? 'Download failed') }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const SIGNED_IN_EVENT = 'fcms-signed-in'
export async function signIn(userId: string, password: string) {
  const r = await api<{ token: string }>('/auth/login', { method: 'POST', body: { userId, password } })
  setSessionToken(r.token)
  window.dispatchEvent(new Event(SIGNED_IN_EVENT))
}
/** System Administrator: continue as another user in this tab (or back to the admin), without a password. */
export async function viewAs(userId: string) {
  const r = await api<{ token: string }>('/auth/view-as', { method: 'POST', body: { userId } })
  setSessionToken(r.token)
  window.dispatchEvent(new Event(SIGNED_IN_EVENT))
}

/** The current tab's session, kept up to date on sign-in, view-as and sign-out; `reason` says why it ended. */
export function useSession(): { session: Session | null; reason?: string } {
  const [state, setState] = useState<{ session: Session | null; reason?: string }>(() => ({ session: getSession() }))
  useEffect(() => {
    const signedIn = () => setState({ session: getSession() })
    const signedOut = (e: Event) => setState({ session: null, reason: (e as CustomEvent<string | undefined>).detail })
    window.addEventListener(SIGNED_IN_EVENT, signedIn)
    window.addEventListener(SIGNED_OUT_EVENT, signedOut)
    return () => { window.removeEventListener(SIGNED_IN_EVENT, signedIn); window.removeEventListener(SIGNED_OUT_EVENT, signedOut) }
  }, [])
  return state
}

/** Query scoped to the current user (cache is cleared when the user switches). */
/** keepPrevious: while a changed list (new filter or search) loads, keep showing the last rows instead of a spinner. */
export function useApi<T = any>(path: string | null, opts: { refetchInterval?: number | false | ((query: { state: { data: T | undefined } }) => number | false); keepPrevious?: boolean } = {}) {
  return useQuery<T>({
    queryKey: [getUserId(), path], queryFn: () => api<T>(path!), enabled: !!path, refetchInterval: opts.refetchInterval as any,
    placeholderData: opts.keepPrevious ? keepPreviousData : undefined,
    // A refusal from the server (403 Chinese wall, 404 not found...) will not change on retry: fetch once and show the message.
    retry: (n, e: any) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2,
  })
}

/** Run a mutation, toast the outcome, refresh all queries. */
export function useAct() {
  const qc = useQueryClient()
  const toast = useToast()
  return async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
    try {
      const r = await fn()
      if (success) toast(success)
      await qc.invalidateQueries()
      return r
    } catch (e: any) {
      toast(e.message ?? 'Something went wrong', true)
      return undefined
    }
  }
}
