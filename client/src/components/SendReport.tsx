import { useEffect, useState } from 'react'
import { api, download, useAct, useApi } from '../api'
import { useMe } from './Layout'
import { ErrorBox, Field, fmtDateTime, Loading, Modal } from './ui'

/** Download the Word report of the steps done so far. Unsaved edits are saved first, so the report includes them. */
export function GenerateReportButton({ c, save, className = 'btn' }: { c: any; save?: () => Promise<unknown>; className?: string }) {
  const act = useAct()
  const [busy, setBusy] = useState(false)
  return <button className={className} disabled={busy} title="Word report of the steps completed so far, in English and Arabic" onClick={async () => {
    setBusy(true)
    if (!save || (await save()) !== undefined) await act(() => download(`/cases/${c.id}/report.docx`, `${c.id}-${c.closed ? '' : 'interim-'}report.docx`), 'Report generated (Word)')
    setBusy(false)
  }}>{busy ? 'Generating report…' : 'Generate report (.docx)'}</button>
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
  kind: string; subject: string; body: string; attachment: string; whistleblower: boolean
  teams: { id: string; label: string; email: string; restricted: boolean; suggested: boolean }[]
  people: { id: string; name: string; email: string; role: string }[]
}

function SendReportDialog({ caseId, onClose }: { caseId: string; onClose: () => void }) {
  const act = useAct()
  const q = useApi<Draft>(`/cases/${caseId}/report-email`)
  const d = q.data
  const [teams, setTeams] = useState<string[]>([])
  const [people, setPeople] = useState<string[]>([])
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
  const restrictedKey = restricted.map((t) => t.id).join()
  useEffect(() => setConfirmed(false), [restrictedKey]) // a changed selection must be confirmed again
  const ready = loaded && teams.length + people.length > 0 && !!subject.trim() && !!body.trim() && (!restricted.length || confirmed) && !busy
  const send = async () => {
    setBusy(true)
    const r = await act(() => api(`/cases/${caseId}/report-email`, { method: 'POST', body: { teams, people, subject, body, confirmConfidential: confirmed } }), 'Report sent: see the Email outbox')
    setBusy(false)
    if (r) onClose()
  }
  return (
    <Modal wide title="Send report to teams" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-accent" disabled={!ready} onClick={send}>{busy ? 'Preparing and sending…' : 'Send report'}</button></>}>
      {q.error ? <ErrorBox error={q.error} /> : !d || !loaded ? <Loading /> : (
        <div className="stack">
          <fieldset className="pick-list">
            <legend className="kpi-label">Send to teams</legend>
            {d.teams.map((t) => <label key={t.id} className="check"><input type="checkbox" checked={teams.includes(t.id)} onChange={() => toggle(teams, setTeams, t.id)} />{t.label} <span className="small muted">{t.restricted ? 'cannot view whistleblower cases' : t.email}</span></label>)}
          </fieldset>
          {d.people.length > 0 && (
            <details>
              <summary className="small">Add people by name{people.length ? ` (${people.length} selected)` : ''}</summary>
              <div className="pick-list" style={{ marginTop: 8 }}>
                {d.people.map((x) => <label key={x.id} className="check"><input type="checkbox" checked={people.includes(x.id)} onChange={() => toggle(people, setPeople, x.id)} />{x.name} <span className="small muted">{x.role}</span></label>)}
              </div>
            </details>
          )}
          {restricted.length > 0 && (
            <div className="alert-box warn small" role="alert">
              <div className="stack" style={{ gap: 8 }}>
                <div><b>Confidential whistleblower case.</b> {restricted.map((t) => t.label).join(', ')} cannot open this case in the app. Sending the report gives them its full content, including the allegation and the people involved.</div>
                <label className="check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />I confirm they may receive this confidential report. My confirmation is recorded in the audit trail.</label>
              </div>
            </div>
          )}
          <Field label="Subject" req><input className="input" maxLength={250} value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
          <Field label="Message" req><textarea rows={13} maxLength={10000} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          <div className="small muted">Attached: <b>{d.attachment}</b> (English and Arabic). The report and the sent email are kept in the evidence vault.</div>
        </div>
      )}
    </Modal>
  )
}
