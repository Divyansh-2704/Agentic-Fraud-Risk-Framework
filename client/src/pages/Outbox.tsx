import { useState } from 'react'
import { Link } from 'react-router-dom'
import { download, useAct, useApi } from '../api'
import { Icon } from '../aureon/aureon-ui'
import { Badge, Card, DataTable, fmtDateTime, Loading, Modal } from '../components/ui'

/** What happened to one address of an email. */
const STATUS: Record<string, { label: string; tone: 'ok' | 'red' | 'grey' | 'orange' | 'outline'; help: string }> = {
  sent: { label: 'Delivered', tone: 'ok', help: 'Accepted by the mail server for delivery.' },
  failed: { label: 'Failed', tone: 'red', help: 'Not delivered.' },
  demo: { label: 'Demo address', tone: 'grey', help: 'A demo address on a reserved .example domain: recorded here only.' },
  off: { label: 'Not sent', tone: 'orange', help: 'Real email delivery was not set up when this email was sent: recorded here only.' },
  pending: { label: 'Sending…', tone: 'outline', help: 'Delivery was still in progress.' },
}
const KIND: Record<string, string> = { team: 'Team', person: 'Colleague', typed: 'Typed address', cc: 'Cc (sender)' }

/** Summary of the delivery results for the list. */
function Delivery({ m }: { m: any }) {
  const r: any[] = m.recipients ?? []
  if (!r.length) return <span className="small muted">Outbox only</span>
  const n = (s: string) => r.filter((x) => x.status === s && x.kind !== 'cc').length
  return (
    <span className="row" style={{ gap: 4 }}>
      {n('sent') > 0 && <Badge tone="ok">{n('sent')} delivered</Badge>}
      {n('failed') > 0 && <Badge tone="red">{n('failed')} failed</Badge>}
      {n('sent') + n('failed') === 0 && <span className="small muted">Outbox only</span>}
    </span>
  )
}

/** Outlook integration: every system email (notifications, escalations, reports). Managers / super users see all; others see mail to them and to their team mailbox. */
export function Outbox() {
  const q = useApi<any[]>('/outbox')
  const [sel, setSel] = useState<any>(null)
  const act = useAct()
  if (q.isLoading) return <Loading />
  return (
    <>
      <div className="page-head"><div><div className="crumbs">Admin</div><h1>Email outbox</h1><p>Every email the system sends is recorded here and attached to its alert or case. Report emails are also delivered for real when email sending is set up; each address shows whether it was delivered. You see the emails sent to you and to your team mailbox; managers and the System Administrator see all.</p></div></div>
      <Card pad={false}>
        <DataTable rows={q.data ?? []} onRow={setSel} exportName="outbox" cols={[
          { key: 'ts', label: 'Sent', render: (m) => fmtDateTime(m.ts) }, { key: 'subject', label: 'Subject', render: (m) => <><b>{m.subject}</b>{m.attachments?.length > 0 && <span className="small muted" title={m.attachments.map((a: any) => a.name).join('\n')} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 6 }}><Icon name="file" small />{m.attachments.length} attachment{m.attachments.length > 1 ? 's' : ''}</span>}</> },
          { key: 'to_addr', label: 'To', render: (m) => <span className="small">{m.to_addr}</span> },
          { key: 'delivery', label: 'Delivery', render: (m) => <Delivery m={m} />, value: (m) => (m.recipients ?? []).map((r: any) => r.status).join(' ') },
          { key: 'template', label: 'Template', render: (m) => <span className="mono small">{m.template}</span> },
          { key: 'related_id', label: 'Related', render: (m) => m.related_id ? <Link onClick={(e) => e.stopPropagation()} to={m.related_type === 'case' ? `/cases/${m.related_id}` : `/alerts/${m.related_id}`} className="mono small">{m.related_id}</Link> : '–' }]} />
      </Card>
      {sel && (
        <Modal title={sel.subject} onClose={() => setSel(null)} wide>
          <dl className="kv">
            <dt>To</dt><dd>{sel.to_addr}</dd><dt>Cc</dt><dd>{sel.cc || '–'}</dd><dt>Sent</dt><dd>{fmtDateTime(sel.ts)}</dd>
            {sel.attachments?.length > 0 && <><dt>Attachments</dt><dd className="row" style={{ gap: 6 }}>{sel.attachments.map((a: any, i: number) => (
              <button key={i} className="btn btn-sm" onClick={() => act(() => download(`/outbox/${sel.id}/attachments/${i}`, a.name))}><Icon name="download" small />{a.name} <span className="muted">({Math.ceil(a.size / 1024)} KB)</span></button>
            ))}</dd></>}
          </dl>
          {sel.recipients?.length > 0 && (
            <>
              <div className="hr" />
              <div className="kpi-label" style={{ marginBottom: 6 }}>Recipients and delivery</div>
              <table className="tbl" aria-label="Recipients and delivery">
                <thead><tr><th>Address</th><th>Added as</th><th>Result</th></tr></thead>
                <tbody>{sel.recipients.map((r: any) => (
                  <tr key={r.address}>
                    <td className="mono small">{r.address}{r.label && <div className="muted" style={{ fontFamily: 'inherit' }}>{r.label}</div>}</td>
                    <td className="small">{KIND[r.kind] ?? r.kind}</td>
                    <td><span title={STATUS[r.status]?.help}><Badge tone={STATUS[r.status]?.tone ?? 'outline'}>{STATUS[r.status]?.label ?? r.status}</Badge></span>{r.error && <div className="small" style={{ color: 'var(--au-red-600)', marginTop: 3 }}>{r.error}</div>}{r.status === 'sent' && <div className="small muted">{fmtDateTime(r.updated_at)}</div>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </>
          )}
          <div className="hr" />
          <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{sel.body}</pre>
        </Modal>
      )}
    </>
  )
}
