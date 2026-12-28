import { useEffect, useState, type FormEvent } from 'react'
import { ROLES, type Role } from '../../../shared/src/index'
import { api, signIn } from '../api'
import { Icon, Logo } from '../aureon/aureon-ui'

type Person = { id: string; name: string; roles: Role[] }
const roleText = (p: Person) => p.roles.map((r) => ROLES[r]).join(' · ')

/** Aureon sign-in page: choose the person, type the password. The sign-in lasts for this browser tab. */
export function Login({ reason }: { reason?: string }) {
  const [people, setPeople] = useState<Person[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [userId, setUserId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  // Sign In glows once both fields are filled (the page never learns anything about the real password).
  const ready = !!userId && password.length > 0

  useEffect(() => {
    api<Person[]>('/auth/users').then(setPeople).catch(() => setLoadError('Cannot reach the server. Start it (npm run dev) and reload this page.'))
  }, [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!userId) return setError('Choose who you are.')
    if (!password) return setError('Type your password.')
    setBusy(true); setError(''); setShow(false)
    try { await signIn(userId, password) } catch (err: any) { setError(err.message ?? 'Sign-in failed.'); setPassword('') } finally { setBusy(false) }
  }

  return (
    <div className="app">
      <div className="login">
        <div className="lg-left">
          <form className="lg-form" onSubmit={submit} noValidate>
            <div className="powered" style={{ color: 'var(--au-primary-600)' }}><span className="pwlogo"><Logo /></span><span style={{ color: 'var(--au-gray-700)' }}>Powered by <b>AUREON</b></span></div>
            <div>
              <h1 className="lg-h">Fraud Risk Framework</h1>
              <div className="lg-tag">Agentic FAMS + FCMS. Sign in to see your work.</div>
            </div>
            {reason && !error && <p className="callout amber" role="status">{reason}</p>}
            {loadError && <p className="callout red" role="alert">{loadError}</p>}
            <div className="fld">
              <label htmlFor="lg-user">User</label>
              <select id="lg-user" value={userId} onChange={(e) => { setUserId(e.target.value); setError('') }} disabled={!people} autoFocus>
                <option value="">{people ? 'Choose who you are' : 'Loading users…'}</option>
                {people?.map((p) => <option key={p.id} value={p.id}>{p.name}: {roleText(p)}</option>)}
              </select>
            </div>
            <div className="fld">
              <label htmlFor="lg-pw">Password</label>
              <div className="pw-wrap">
                <input id="lg-pw" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setError('') }}
                  aria-invalid={!!error} aria-describedby={error ? 'lg-err' : undefined} spellCheck={false} autoCapitalize="off" />
                <button type="button" className="pw-eye" onClick={() => setShow((s) => !s)} aria-pressed={show}
                  aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide password' : 'Show password'}>
                  <Icon name={show ? 'eye-off' : 'eye'} small />
                </button>
              </div>
            </div>
            {error && <p id="lg-err" className="callout red" role="alert">{error}</p>}
            <button type="submit" className={`btn go${ready ? ' ready' : ''}`} style={{ justifyContent: 'center', width: '100%', minHeight: 44 }} disabled={busy || !people}>
              <span>{busy ? 'Signing in…' : 'Sign In'}</span><span className="arr"><Icon name="arrow-right" small /></span>
            </button>
            <p className="small muted" style={{ margin: 0 }}>Each tab keeps its own sign-in, so you can work as two people side by side. Sessions end after 8 hours.</p>
          </form>
        </div>
        <div className="lg-right">
          <div />
          <div>
            <h2>Every alert and case.<br />One clear trail.</h2>
            <div className="amber">Fraud Operations · FP&amp;I · Governance · HR</div>
          </div>
          <div className="status"><Icon name="lock" small />Auronova Consulting prototype · synthetic data only</div>
        </div>
      </div>
    </div>
  )
}
