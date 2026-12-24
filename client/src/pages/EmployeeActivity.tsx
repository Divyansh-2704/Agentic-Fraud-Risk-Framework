import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import * as XLSX from 'xlsx'
import { api, useApi } from '../api'
import { hasRole, useMe } from '../components/Layout'
import { Badge, Card, DataTable, ErrorBox, fmtDateTime, fmtDur, initials, Kpi, Loading, Modal, Select, StatusBadge, Tabs, useToast, KpiRow } from '../components/ui'

type Employee = {
  id: string; name: string; email: string; dept: string; role_names: string[]; open_alerts: number; open_cases: number; overdue: number
  closed_this_month: number; avg_alert_tat_ms: number | null; actions: number; last_activity: string | null
}
type RecordRow = { kind: string; id: string; customer_name: string | null; status: string; stage: string; assigned_name: string | null; priority: string | null; created_at: string; closed: boolean; overdue: boolean; involvement: string; actions: number; last_action: string | null }
type Entry = { ts: string; kind: 'Alert' | 'Case' | 'Diary'; ref: string; action: string; from_status: string | null; to_status: string | null; comment: string | null }

const trailKind = (kind: string) => (kind === 'Alert' ? 'alert' : 'case')
const recordPath = (kind: string, id: string) => (kind === 'Alert' ? `/alerts/${id}` : `/cases/${id}`)

/** Admin: pick an employee, then see their workload, the alerts and cases they worked on, their own timeline, the emails they triggered, and any record's full audit trail. */
export function EmployeeActivity() {
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const selected = params.get('user')
  if (!hasRole(me, 'SUPER_USER')) return <div className="alert-box error">Only a super user can see employee activity.</div>
  return (
    <>
      <div className="page-head">
        <div>
          <div className="crumbs">Admin{selected && <> / <Link to="/admin/activity">Employee activity</Link></>}</div>
          <h1>Employee activity</h1>
          <p>{selected ? 'Everything this employee worked on, step by step. Click an alert or case to see its full audit trail.' : 'Choose an employee to see their alerts, cases, actions, emails and audit trails.'}</p>
        </div>
      </div>
      {selected ? <EmployeeDetail userId={selected} onBack={() => setParams({})} /> : <EmployeePicker onPick={(id) => setParams({ user: id })} />}
    </>
  )
}

function EmployeePicker({ onPick }: { onPick: (id: string) => void }) {
  const q = useApi<Employee[]>('/admin/employees')
  const [term, setTerm] = useState('')
  if (q.isLoading) return <Loading />
  if (q.error) return <ErrorBox error={q.error} />
  const list = (q.data ?? []).filter((e) => !term || `${e.name} ${e.role_names.join(' ')} ${e.dept}`.toLowerCase().includes(term.toLowerCase()))
  return (
    <div className="stack">
      <input className="input" style={{ maxWidth: 360 }} placeholder="Find an employee by name, role or team…" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Find an employee" />
      <div className="emp-grid">
        {list.map((e) => (
          <button key={e.id} type="button" className="emp-card" onClick={() => onPick(e.id)} aria-label={`Open activity for ${e.name}`}>
            <div className="emp-head">
              <div className="avatar">{initials(e.name)}</div>
              <div style={{ minWidth: 0 }}><div className="emp-name">{e.name}</div><div className="small muted emp-roles" title={e.role_names.join(' · ')}>{e.role_names.join(' · ')}</div></div>
            </div>
            <dl className="emp-stats">
              <div><dt>Open alerts</dt><dd>{e.open_alerts}</dd></div>
              <div><dt>Open cases</dt><dd>{e.open_cases}</dd></div>
              <div className={e.overdue ? 'alarm' : ''}><dt>Overdue</dt><dd>{e.overdue}</dd></div>
              <div><dt>Closed (month)</dt><dd>{e.closed_this_month}</dd></div>
            </dl>
            <div className="small muted">{e.actions} actions recorded · last active {e.last_activity ? fmtDateTime(e.last_activity) : 'never'}</div>
          </button>
        ))}
        {list.length === 0 && <div className="empty sm"><b>No employee matches “{term}”</b><span>Change the search to see more people.</span></div>}
      </div>
    </div>
  )
}

function EmployeeDetail({ userId, onBack }: { userId: string; onBack: () => void }) {
  const toast = useToast()
  const emps = useApi<Employee[]>('/admin/employees')
  const recs = useApi<{ employee: any; rows: RecordRow[] }>(`/admin/employees/${userId}/records`)
  const [tab, setTab] = useState('records')
  const [scope, setScope] = useState<'all' | 'open' | 'closed'>('all')
  const [range, setRange] = useState({ from: '', to: '', kind: '' })
  const tlPath = `/admin/employees/${userId}/timeline?${new URLSearchParams(Object.entries(range).filter(([, v]) => v)).toString()}`
  const timeline = useApi<Entry[]>(tab === 'timeline' ? tlPath : null)
  const emails = useApi<any[]>(`/admin/employees/${userId}/emails`)
  const [trail, setTrail] = useState<{ kind: string; id: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const e = emps.data?.find((x) => x.id === userId)
  const rows = useMemo(() => (recs.data?.rows ?? []).filter((r) => scope === 'all' || (scope === 'open' ? !r.closed : r.closed)), [recs.data, scope])
  if (emps.isLoading || recs.isLoading) return <Loading />
  if (recs.error) return <ErrorBox error={recs.error} />
  if (!e) return <ErrorBox error="Unknown employee." />

  const exportAll = async () => {
    setBusy(true)
    try {
      const x = await api<any>(`/admin/employees/${userId}/export`)
      const wb = XLSX.utils.book_new()
      const sheet = (name: string, data: Record<string, unknown>[]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.length ? data : [{ note: 'No rows' }]), name)
      sheet('Summary', [{
        Employee: x.summary.name, Email: x.summary.email, Team: x.summary.dept, Roles: x.summary.role_names.join(', '), 'Open alerts': x.summary.open_alerts, 'Open cases': x.summary.open_cases,
        Overdue: x.summary.overdue, 'Closed this month': x.summary.closed_this_month, 'Avg alert TAT (h)': x.summary.avg_alert_tat_ms == null ? '' : Math.round(x.summary.avg_alert_tat_ms / 360_000) / 10,
        'Actions recorded': x.summary.actions, 'Last activity': x.summary.last_activity ?? '', 'Exported at': new Date().toISOString(),
      }])
      sheet('Alerts & cases', x.rows.map((r: RecordRow) => ({ Type: r.kind, ID: r.id, Customer: r.customer_name ?? '', Stage: r.stage, Status: r.status, 'Assigned to': r.assigned_name ?? '', Involvement: r.involvement, 'Their actions': r.actions, 'Last action': r.last_action ?? '', Created: r.created_at })))
      sheet('Timeline', x.timeline.map((t: Entry) => ({ When: t.ts, Type: t.kind, Record: t.ref, Action: t.action, From: t.from_status ?? '', To: t.to_status ?? '', Comment: t.comment ?? '' })))
      sheet('Emails', x.emails.map((m: any) => ({ Sent: m.ts, Subject: m.subject, To: m.to_addr, Cc: m.cc ?? '', Record: m.related_id ?? '', Template: m.template ?? '', 'Linked by': m.matched })))
      sheet('Audit trails', x.trails.map((t: any) => ({ Record: t.record, Type: t.kind, When: t.ts, By: t.actor_name ?? t.actor, Action: t.action, From: t.from_status ?? '', To: t.to_status ?? '', Comment: t.comment ?? '', 'By this employee': t.actor === userId ? 'Yes' : '' })))
      XLSX.writeFile(wb, `activity-${e.name.replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.xlsx`)
      toast('Activity exported to Excel')
    } catch (err: any) { toast(err?.message ?? 'Export failed', true) } finally { setBusy(false) }
  }

  const open = (recs.data?.rows ?? []).filter((r) => !r.closed).length
  return (
    <div className="stack">
      <div className="card card-pad emp-banner">
        <div className="row" style={{ gap: 12 }}>
          <div className="avatar" style={{ width: 44, height: 44, fontSize: 16 }}>{initials(e.name)}</div>
          <div><div style={{ fontSize: 18, fontWeight: 700, color: 'var(--au-slate-900)' }}>{e.name}</div><div className="small muted">{e.role_names.join(' · ')} · {e.dept} · {e.email}</div></div>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={onBack}>Change employee</button>
          <button type="button" className="btn btn-primary" onClick={exportAll} disabled={busy}>{busy ? 'Exporting…' : 'Export to Excel'}</button>
        </div>
      </div>
      <KpiRow>
        <Kpi label="Open alerts" value={e.open_alerts} icon="bell" onClick={() => { setTab('records'); setScope('open') }} />
        <Kpi label="Open cases" value={e.open_cases} icon="folder" onClick={() => { setTab('records'); setScope('open') }} />
        <Kpi label="Overdue" value={e.overdue} tone={e.overdue ? 'alarm' : undefined} icon="clock" />
        <Kpi label="Closed this month" value={e.closed_this_month} icon="archive" onClick={() => { setTab('records'); setScope('closed') }} />
        <Kpi label="Avg alert TAT" value={e.avg_alert_tat_ms == null ? '–' : fmtDur(e.avg_alert_tat_ms)} icon="clock" sub="alerts they decided" />
        <Kpi label="Actions recorded" value={e.actions} icon="history" sub={e.last_activity ? `last ${fmtDateTime(e.last_activity)}` : 'no activity yet'} onClick={() => setTab('timeline')} />
      </KpiRow>
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'records', label: `Alerts & cases (${recs.data?.rows.length ?? 0})` },
        { id: 'timeline', label: 'Timeline' },
        { id: 'emails', label: `Emails sent (${emails.data?.length ?? '…'})` },
      ]} />
      {tab === 'records' && (
        <Card pad={false} title={<>Alerts and cases <span className="small muted">({open} open)</span></>} actions={
          <div className="row" role="group" aria-label="Show">
            {(['all', 'open', 'closed'] as const).map((s) => <button key={s} type="button" className={`btn btn-sm ${scope === s ? 'btn-primary' : ''}`} aria-pressed={scope === s} onClick={() => setScope(s)}>{s === 'all' ? 'All' : s === 'open' ? 'Open' : 'Closed'}</button>)}
          </div>}>
          <DataTable rows={rows} onRow={(r) => setTrail({ kind: r.kind, id: r.id })} empty="This employee has not worked on any alert or case yet." cols={[
            { key: 'kind', label: 'Type', render: (r) => <Badge tone={r.kind === 'Alert' ? 'outline' : 'orange'}>{r.kind}</Badge> },
            { key: 'id', label: 'ID', render: (r) => <span className="mono">{r.id}</span> },
            { key: 'customer_name', label: 'Customer' },
            { key: 'stage', label: 'Current stage', render: (r) => <span className="small">{r.stage}</span> },
            { key: 'status', label: 'Status', render: (r) => <>{<StatusBadge s={r.status} />} {r.overdue && <Badge tone="red">Overdue</Badge>}</> },
            { key: 'involvement', label: 'Their part', render: (r) => <span className="small">{r.involvement || '–'}</span> },
            { key: 'actions', label: 'Their actions' },
            { key: 'last_action', label: 'Last action', render: (r) => fmtDateTime(r.last_action) },
          ]} />
        </Card>
      )}
      {tab === 'timeline' && (
        <Card pad={false} title="Every action by this employee, newest first" actions={
          <div className="row">
            <label className="small muted">From <input className="input" type="date" value={range.from} onChange={(ev) => setRange({ ...range, from: ev.target.value })} style={{ width: 150 }} /></label>
            <label className="small muted">To <input className="input" type="date" value={range.to} onChange={(ev) => setRange({ ...range, to: ev.target.value })} style={{ width: 150 }} /></label>
            <div style={{ width: 130 }}><Select value={range.kind} placeholder="All types" onChange={(k) => setRange({ ...range, kind: k })} options={['Alert', 'Case', 'Diary']} /></div>
          </div>}>
          {timeline.isLoading ? <Loading /> : timeline.error ? <ErrorBox error={timeline.error} /> : (
            <DataTable rows={(timeline.data ?? []).map((t, i) => ({ ...t, id: `${t.ts}-${i}` }))} maxHeight={600} onRow={(t) => setTrail({ kind: t.kind === 'Alert' ? 'Alert' : 'Case', id: t.ref })} empty="No actions in this period." cols={[
              { key: 'ts', label: 'When', render: (t) => fmtDateTime(t.ts) },
              { key: 'kind', label: 'Type' },
              { key: 'ref', label: 'Record', render: (t) => <span className="mono">{t.ref}</span> },
              { key: 'action', label: 'Action', render: (t) => <b style={{ fontWeight: 600 }}>{t.action}</b> },
              { key: 'to_status', label: 'Status change', render: (t) => (t.to_status && t.from_status !== t.to_status ? <span className="small">{t.from_status ?? '–'} → {t.to_status}</span> : '–') },
              { key: 'comment', label: 'Comment', render: (t) => <span className="small" style={{ whiteSpace: 'pre-wrap' }}>{t.comment ?? ''}</span> },
            ]} />
          )}
        </Card>
      )}
      {tab === 'emails' && (
        <Card pad={false} title="System emails triggered by this employee's actions">
          {emails.isLoading ? <Loading /> : (
            <DataTable rows={emails.data ?? []} maxHeight={600} empty="No emails were sent as a result of this employee's actions." cols={[
              { key: 'ts', label: 'Sent', render: (m) => fmtDateTime(m.ts) },
              { key: 'subject', label: 'Subject', render: (m) => <b style={{ fontWeight: 600 }}>{m.subject}</b> },
              { key: 'to_addr', label: 'To', render: (m) => <span className="small">{m.to_addr}</span> },
              { key: 'related_id', label: 'Record', render: (m) => (m.related_id ? <button type="button" className="btn btn-sm btn-ghost mono" onClick={() => setTrail({ kind: m.related_type === 'alert' ? 'Alert' : 'Case', id: m.related_id })}>{m.related_id}</button> : '–') },
            ]} />
          )}
        </Card>
      )}
      {trail && <TrailModal kind={trail.kind} id={trail.id} employeeId={userId} employeeName={e.name} onClose={() => setTrail(null)} />}
    </div>
  )
}

/** Full audit trail of one alert or case; the selected employee's own steps are highlighted. */
function TrailModal({ kind, id, employeeId, employeeName, onClose }: { kind: string; id: string; employeeId: string; employeeName: string; onClose: () => void }) {
  const t = useApi<any>(`/admin/trail/${trailKind(kind)}/${id}`)
  const mine = (t.data?.events ?? []).filter((ev: any) => ev.actor === employeeId).length
  return (
    <Modal wide title={<>{t.data?.kind ?? kind} <span className="mono">{id}</span> · audit trail</>} onClose={onClose}
      footer={<><Link className="btn" to={recordPath(t.data?.kind ?? kind, id)}>Open {t.data?.kind === 'Alert' || kind === 'Alert' ? 'alert' : 'case'}</Link><button type="button" className="btn btn-primary" onClick={onClose}>Close</button></>}>
      {t.isLoading ? <Loading /> : t.error ? <ErrorBox error={t.error} /> : (
        <>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <div>{t.data.customer_name ?? 'No customer'} · <StatusBadge s={t.data.status} /></div>
            <div className="small"><span className="trail-key" /> {mine} of {t.data.events.length} steps by {employeeName}</div>
          </div>
          <ul className="timeline">
            {t.data.events.map((ev: any, i: number) => (
              <li key={i} className={`${ev.actor === employeeId ? 'mine' : ''} ${ev.to_status === 'Closed' ? 'close' : ''}`}>
                <div><b>{ev.action}</b> {ev.to_status && ev.from_status !== ev.to_status && <StatusBadge s={ev.to_status} />} {ev.changes && <Badge tone="outline">fields changed</Badge>}</div>
                <div className="t-when">{fmtDateTime(ev.ts)} · {ev.actor_name ?? ev.actor}</div>
                {ev.comment && <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{ev.comment}</div>}
              </li>
            ))}
          </ul>
          {t.data.emails.length > 0 && <><div className="hr" /><h3>Emails ({t.data.emails.length})</h3>{t.data.emails.map((m: any, i: number) => <div key={i} className="small" style={{ marginTop: 6 }}><b>{m.subject}</b> · to {m.to_addr} · {fmtDateTime(m.ts)}</div>)}</>}
        </>
      )}
    </Modal>
  )
}
