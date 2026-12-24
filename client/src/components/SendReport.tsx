import { useEffect, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { api, download, useAct, useApi } from '../api'
import { useMe } from './Layout'
import { ErrorBox, Field, fmtDateTime, Loading, Modal, useToast } from './ui'

const LANGS = [{ id: 'en', label: 'English' }, { id: 'ar', label: 'Arabic' }] as const

/** Download the Word report of the steps done so far, one button per language. Unsaved edits are saved first, so the report includes them. */
export function ReportButtons({ c, save, className = 'btn' }: { c: any; save?: () => Promise<unknown>; className?: string }) {
  const act = useAct()
  const [busy, setBusy] = useState<string | null>(null)
  const get = async (lang: string, label: string) => {
    setBusy(lang)
    if (!save || (await save()) !== undefined) await act(() => download(`/cases/${c.id}/report.docx?lang=${lang}`, `${c.id}-${c.closed ? '' : 'interim-'}report-${label.toLowerCase()}.docx`), `Report generated (${label}, Word)`)
    setBusy(null)
  }
  return (
    <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
      {LANGS.map((l) => (
        <button key={l.id} className={className} disabled={!!busy} title={`Word report of the steps completed so far, in ${l.label}${l.id === 'ar' ? ' (right to left; typed text machine translated)' : ''}`} onClick={() => get(l.id, l.label)}>
          {busy === l.id ? 'Generating…' : `Report (${l.label})`}
        </button>
      ))}
    </span>
  )
}

/** Shown to the person who completed the last step: send its report to the teams they choose. */
export function SendReportBox({ full }: { full: any }) {
  const me = useMe()
  const [open, setOpen] = useState(false)
  const c = full.case, h = full.handover
  if (!h || c.disabled || (h.actor !== me.id && !me.roles.includes('SUPER_USER'))) return null
  const sent = full.emails.find((e: any) => /_report$/.test(e.template ?? '') && e.ts >= h.ts)
  return (
    <div className="stack send-report" style={{ gap: 8 }}>
      <div className="kpi-label">Step completed: {h.action}</div>
      {sent ? <div className="alert-box ok small">Report sent {fmtDateTime(sent.ts)} to {sent.to_addr}.</div>
        : <div className="small muted">{c.closed ? 'The report has not been emailed yet.' : 'You can email the report of the steps done so far.'} Choose the teams; the email is drafted for you.</div>}
      <button className={`btn ${sent ? '' : 'btn-primary'}`} style={{ justifyContent: 'center' }} onClick={() => setOpen(true)}>{sent ? 'Send report again' : 'Send report to teams'}</button>
      {open && <SendReportDialog caseId={c.id} onClose={() => setOpen(false)} />}
    </div>
  )
}

type Draft = {
  kind: string; subject: string; body: string; attachments: string[]; whistleblower: boolean
  teams: { id: string; label: string; email: string; demo: boolean; restricted: boolean; suggested: boolean }[]
  people: { id: string; name: string; email: string; demo: boolean; role: string }[]
  recent: string[]
  delivery: { on: boolean; from: string | null }
}
type Sent = { delivery: { sent: string[]; failed: { address: string; error: string }[]; demo: string[]; off: string[] } }

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/
const MAX_TYPED = 20
const DemoTag = () => <span className="badge badge-grey" title="Demo address on a reserved .example domain: recorded in the outbox, never delivered">demo address</span>

/**
 * Addresses typed by hand. Enter, comma, semicolon or space adds what was typed; a pasted list ("a@x.com; b@y.com",
 * or "Name <a@x.com>") is split into addresses. Invalid entries stay in the box with a message, so nothing is lost.
 */
function EmailBox({ value, onChange, recent, taken }: { value: string[]; onChange: (v: string[]) => void; recent: string[]; taken: string[] }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const commit = (raw: string) => {
    const parts = raw.split(/[\s,;]+/).map((x) => x.replace(/^.*</, '').replace(/>.*$/, '').trim().toLowerCase()).filter(Boolean)
    if (!parts.length) { setText(''); return }
    const bad = parts.filter((p) => !EMAIL_RE.test(p))
    const next = [...value]
    for (const p of parts) if (EMAIL_RE.test(p) && !next.includes(p) && !taken.includes(p)) next.push(p)
    if (next.length > MAX_TYPED) { setError(`At most ${MAX_TYPED} addresses.`); return }
    onChange(next)
    setText(bad.join(' '))
    setError(bad.length ? `Not a valid email address: ${bad.join(', ')}` : '')
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (['Enter', ',', ';', ' '].includes(e.key)) { e.preventDefault(); commit(text) }
    else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1))
  }
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => { e.preventDefault(); commit(`${text} ${e.clipboardData.getData('text')}`) }
  const suggestions = recent.filter((a) => !value.includes(a) && !taken.includes(a))
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className={`email-box${error ? ' invalid' : ''}`} onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
        {value.map((a) => (
          <span key={a} className="email-chip">{a}<button type="button" aria-label={`Remove ${a}`} onClick={() => onChange(value.filter((x) => x !== a))}>×</button></span>
        ))}
        <input aria-label="Add email addresses" list="recent-report-emails" value={text} placeholder={value.length ? '' : 'name@company.com, then Enter. You can paste a list.'}
          onChange={(e) => { setText(e.target.value); setError('') }} onKeyDown={onKey} onPaste={onPaste} onBlur={() => text.trim() && commit(text)} />
        <datalist id="recent-report-emails">{suggestions.map((a) => <option key={a} value={a} />)}</datalist>
      </div>
      {error && <div className="small" role="alert" style={{ color: 'var(--au-red-600)' }}>{error}</div>}
      {suggestions.length > 0 && (
        <div className="row small" style={{ gap: 6 }}>
          <span className="muted">Used before:</span>
          {suggestions.slice(0, 6).map((a) => <button key={a} type="button" className="chip" onClick={() => onChange([...value, a].slice(0, MAX_TYPED))}>+ {a}</button>)}
        </div>
      )}
    </div>
  )
}

/** The send-report window. `closed` is set when it opens by itself right after the case was closed. */
export function SendReportDialog({ caseId, onClose, closed }: { caseId: string; onClose: () => void; closed?: boolean }) {
  const act = useAct()
  const toast = useToast()
  const q = useApi<Draft>(`/cases/${caseId}/report-email`)
  const d = q.data
  const [teams, setTeams] = useState<string[]>([])
  const [people, setPeople] = useState<string[]>([])
  const [emails, setEmails] = useState<string[]>([])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  // Fill the form once from a fresh draft; a background refresh must not overwrite what the user typed.
  useEffect(() => {
    if (!d || loaded || q.isFetching) return
    setTeams(d.teams.filter((t) => t.suggested).map((t) => t.id)); setSubject(d.subject); setBody(d.body); setLoaded(true)
  }, [d, loaded, q.isFetching])

  const toggle = (list: string[], set: (x: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const restricted = d?.teams.filter((t) => t.restricted && teams.includes(t.id)) ?? []
  // On a whistleblower case, addresses typed by hand belong to people who cannot open the case in the app.
  const outside = d?.whistleblower ? emails : []
  const warnKey = [...restricted.map((t) => t.id), ...outside].join()
  useEffect(() => setConfirmed(false), [warnKey]) // a changed selection must be confirmed again
  const taken = d ? [...d.teams.filter((t) => teams.includes(t.id)).map((t) => t.email), ...d.people.filter((x) => people.includes(x.id)).map((x) => x.email)].map((a) => a.toLowerCase()) : []
  const count = teams.length + people.length + emails.length
  const ready = loaded && count > 0 && !!subject.trim() && !!body.trim() && (!warnKey || confirmed) && !busy
  const send = async () => {
    setBusy(true)
    const r = await act(() => api<Sent>(`/cases/${caseId}/report-email`, { method: 'POST', body: { teams, people, emails, subject, body, confirmConfidential: confirmed } }))
    setBusy(false)
    if (!r) return
    const { sent, failed } = r.delivery
    if (failed.length) toast(`Report saved, but not delivered to ${failed.map((f) => f.address).join(', ')}: ${failed[0].error}`, true)
    else toast(sent.length ? `Report emailed to ${sent.length} address${sent.length > 1 ? 'es' : ''}. See the Email outbox.` : 'Report sent: see the Email outbox.')
    onClose()
  }
  return (
    <Modal wide title={closed ? 'Case closed: send the final report' : 'Send report to teams'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>{closed ? 'Not now' : 'Cancel'}</button><button className="btn btn-accent" disabled={!ready} onClick={send}>{busy ? 'Preparing and sending…' : 'Send report'}</button></>}>
      {q.error ? <ErrorBox error={q.error} /> : !d || !loaded ? <Loading /> : (
        <div className="stack">
          {closed && <div className="alert-box ok small">The case is closed and the final report (English and Arabic Word files) is saved in the evidence vault. Check who it goes to, edit the list if needed, and send. If you choose "Not now", you can send it later from the Workflow panel.</div>}
          <div className={`alert-box ${d.delivery.on ? 'info' : 'warn'} small`}>
            {d.delivery.on
              ? <div>Real email: sent from <b>{d.delivery.from}</b>. Demo addresses are only recorded in the Email outbox.</div>
              : <div>Real email delivery is off: no mail settings in the server's .env. The email is recorded in the Email outbox only.</div>}
          </div>
          <fieldset className="pick-list">
            <legend className="kpi-label">Send to teams</legend>
            {d.teams.map((t) => <label key={t.id} className="check"><input type="checkbox" checked={teams.includes(t.id)} onChange={() => toggle(teams, setTeams, t.id)} />{t.label} <span className="small muted">{t.restricted ? 'cannot view whistleblower cases' : t.email}</span>{t.demo && !t.restricted && <DemoTag />}</label>)}
          </fieldset>
          <fieldset className="stack" style={{ border: 0, margin: 0, padding: 0, gap: 6 }}>
            <legend className="kpi-label" style={{ marginBottom: 6 }}>Add email addresses{emails.length ? ` (${emails.length})` : ''}</legend>
            <EmailBox value={emails} onChange={setEmails} recent={d.recent} taken={taken} />
          </fieldset>
          {d.people.length > 0 && (
            <details>
              <summary className="small">Add colleagues by name{people.length ? ` (${people.length} selected)` : ''}</summary>
              <div className="pick-list" style={{ marginTop: 8 }}>
                {d.people.map((x) => <label key={x.id} className="check"><input type="checkbox" checked={people.includes(x.id)} onChange={() => toggle(people, setPeople, x.id)} />{x.name} <span className="small muted">{x.role}</span>{x.demo && <DemoTag />}</label>)}
              </div>
            </details>
          )}
          {warnKey && (
            <div className="alert-box warn small" role="alert">
              <div className="stack" style={{ gap: 8 }}>
                <div><b>Confidential whistleblower case.</b> {[...restricted.map((t) => t.label), ...outside].join(', ')} cannot open this case in the app. Sending the report gives them its full content, including the allegation and the people involved.</div>
                <label className="check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />I confirm they may receive this confidential report. My confirmation is recorded in the audit trail.</label>
              </div>
            </div>
          )}
          <Field label="Subject" req><input className="input" maxLength={250} value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
          <Field label="Message" req><textarea rows={12} maxLength={10000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          <div className="small muted">Attached: {d.attachments.map((a, i) => <span key={a}>{i > 0 && ' and '}<b>{a}</b></span>)}. The reports and the sent email are kept in the evidence vault; every address and its delivery result are recorded.</div>
        </div>
      )}
    </Modal>
  )
}
