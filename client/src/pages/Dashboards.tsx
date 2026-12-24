import { Fragment, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ENTITIES } from '../../../shared/src/index'
import { api, useAct, useApi } from '../api'
import { BarList, Columns, SectionHeading } from '../aureon/aureon-ui'
import { AiAssist } from '../components/AiAssist'
import { hasRole, useMe } from '../components/Layout'
import { Empty, exportXlsx, Field, fmtAed, fmtDateTime, Kpi, KpiRow, Loading, Select, Tabs } from '../components/ui'

/** FR-CASE-0138..0149: pre-defined dashboards, filters, table + chart views, Excel export, TAT per actor. */
export function Dashboards() {
  const me = useMe()
  const act = useAct()
  const nav = useNavigate()
  const users = useApi<any[]>('/users')
  const [f, setF] = useState({ from: '', to: '', entity: '', user: '' })
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const q = useApi<any>(`/dashboard?${new URLSearchParams(Object.fromEntries(Object.entries(f).filter(([, v]) => v)))}`)
  const d = q.data
  return (
    <>
      <div className="page-head">
        <div>
          <div className="crumbs">Insight</div>
          <h1>Reports & dashboards</h1>
          <p>Real-time, filtered by your Chinese-wall access. TAT excludes weekends and configured holidays.</p>
        </div>
        {hasRole(me, 'MANAGER', 'SUPER_USER') && <button className="btn btn-accent" onClick={() => act(() => api('/jobs/daily-sla-summary', { method: 'POST' }), 'Daily SLA breach summary emailed (cc managers)')}>Send daily SLA breach email</button>}
      </div>
      <div className="dfilters">
        <Field label="From"><input className="input" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To"><input className="input" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Field label="Entity"><Select value={f.entity} onChange={(v) => setF({ ...f, entity: v })} placeholder="All entities" options={ENTITIES} /></Field>
        <div className="dwide"><Field label="User"><Select value={f.user} onChange={(v) => setF({ ...f, user: v })} placeholder="All users" options={(users.data ?? []).map((u) => ({ value: u.id, label: u.name }))} /></Field></div>
        <span className="spacer" />
        <Tabs look="seg" label="Show as" value={view} onChange={(v) => setView(v as any)} tabs={[{ id: 'chart', label: 'Charts' }, { id: 'table', label: 'Tables' }]} />
      </div>
      {!d ? <Loading /> : (
        <>
          <KpiRow cols={4}>
            <Kpi label="Open alerts" value={d.kpis.openAlerts} icon="bell" onClick={() => nav('/alerts')} />
            <Kpi label="Overdue alerts" value={d.kpis.overdueAlerts} tone="alarm" icon="clock" sub="Past their SLA" onClick={() => nav('/alerts')} />
            <Kpi label="Held transactions" value={d.kpis.heldTxns} tone="warn" icon="lock" sub="Waiting for a decision" onClick={() => nav('/prevention')} />
            <Kpi label="Open cases" value={d.kpis.openCases} icon="folder" onClick={() => nav('/cases')} />
            <Kpi label="Closed cases" value={d.kpis.closedCases} icon="archive" />
            <Kpi label="False-positive rate" value={`${d.kpis.fpRate}%`} icon="target" sub="of closed alerts" />
            <Kpi label="Avg alert TAT" value={`${d.kpis.avgAlertTatH} h`} icon="clock" sub="Business hours" />
            <Kpi label="Net loss" value={fmtAed(d.kpis.netLossAed)} icon="wallet" sub={`Recovered ${fmtAed(d.kpis.recoveredAed)}`} />
          </KpiRow>

          <SectionHeading>Alerts and cases</SectionHeading>
          <div className="exgrid">
            <Panel title="Alert volume: last 14 days" note="Detection and prevention alerts raised per day." view={view} rows={d.trend} cols={[['date', 'Date'], ['detection', 'Detection'], ['prevention', 'Prevention']]} name="alert-trend">
              <Columns series={[{ label: 'Detection', tone: '1' }, { label: 'Prevention', tone: '2' }]} onSelect={() => nav('/alerts')}
                data={d.trend.map((t: any, i: number) => ({ label: shortDay(t.date), state: i === d.trend.length - 1 ? 'now' : undefined, values: [t.detection, t.prevention] }))} />
            </Panel>
            <Panel title="Cases by status" note="Open a status to see its cases." view={view} rows={d.casesByStatus} cols={[['name', 'Status'], ['value', 'Cases']]} name="cases-status" onRow={() => nav('/cases')}>
              <BarList rows={d.casesByStatus.map((s: any) => ({ label: s.name, value: s.value, onClick: () => nav('/cases') }))} />
            </Panel>
          </div>
          <div className="exgrid">
            <Panel title="Average business hours per stage" note="TAT per actor (FR-CASE-0141)." view={view} rows={d.tatByStage} cols={[['stage', 'Stage'], ['avgHours', 'Avg hours'], ['count', 'Transitions']]} name="tat-stage">
              <BarList rows={d.tatByStage.map((s: any) => ({ label: s.stage, value: s.avgHours }))} />
            </Panel>
            <RiskPanel view={view} l1Rows={d.casesByRisk} l2Rows={d.casesByRiskL2} />
          </div>

          <SectionHeading>Rules and people</SectionHeading>
          <section className="ccard">
            <div className="cch"><div><h3>Rule precision: feedback to DSP</h3><p>Use the date filter above to compare periods. "Last 7 days" shows how recent decisions moved each rule.</p></div><button className="btn btn-sm" onClick={() => exportXlsx(d.rulePrecision, 'rule-precision')}>Export</button></div>
            <div className="scrollx"><table className="tbl"><thead><tr><th>Rule</th><th className="num">Closed</th><th className="num">Fraud</th><th className="num">False +ve</th><th title="Closed in the last 7 days (of which false positive)">Last 7 days</th><th>Last decision</th><th style={{ minWidth: 150 }}>Precision</th></tr></thead>
              <tbody>{d.rulePrecision.map((r: any) => <tr key={r.rule}><td><span className="mono small">{r.rule}</span><div className="small muted">{r.name}</div></td><td className="num">{r.closed}</td><td className="num">{r.fraud}</td><td className="num">{r.fp}</td><td className="small">{r.closed7d ? <>{r.closed7d} closed<div className="muted">{r.fp7d} false +ve</div></> : <span className="muted">–</span>}</td><td className="small">{fmtDateTime(r.lastDecisionAt)}</td><td><Meter pct={r.precision} /></td></tr>)}</tbody></table></div>
          </section>
          <div className="exgrid">
            <section className="ccard">
              <div className="cch"><div><h3>TAT per actor</h3><p>Business hours per stage.</p></div><button className="btn btn-sm" onClick={() => exportXlsx(d.tatByActor, 'tat-by-actor')}>Export</button></div>
              <div className="scrollx"><table className="tbl"><thead><tr><th>Actor</th><th className="num">Actions</th><th className="num">Avg hours per stage</th></tr></thead>
                <tbody>{d.tatByActor.map((r: any) => <tr key={r.actor}><td>{r.actor}</td><td className="num">{r.actions}</td><td className="num">{r.avgHours}</td></tr>)}</tbody></table></div>
            </section>
            <section className="ccard">
              <div className="cch"><div><h3>Open workload by user</h3><p>Alerts and cases each person holds now.</p></div></div>
              <div className="scrollx"><table className="tbl"><thead><tr><th>User</th><th className="num">Alerts</th><th className="num">Cases</th></tr></thead><tbody>{d.workload.map((w: any) => <tr key={w.user}><td>{w.user}</td><td className="num">{w.alerts}</td><td className="num">{w.cases}</td></tr>)}</tbody></table></div>
            </section>
          </div>

          <SectionHeading>Prevention and losses</SectionHeading>
          <div className="exgrid">
            <section className="ccard">
              <div className="cch"><div><h3>Prevention MI</h3><p>Held transactions and decisions (FR-ALT-055).</p></div></div>
              <dl className="kv"><dt>Held now</dt><dd>{d.preventionMi.held}</dd><dt>SLA breached</dt><dd style={{ color: 'var(--au-red-700)' }}>{d.preventionMi.breached}</dd><dt>Avg time to decide</dt><dd>{d.preventionMi.avgDecisionMin} min</dd>
                {d.preventionMi.colour.map((c: any) => <Fragment key={c.name}><dt>Code {c.name}</dt><dd>{c.value}</dd></Fragment>)}
                {d.preventionMi.decided.map((c: any) => <Fragment key={`d-${c.name}`}><dt>Decided: {c.name}</dt><dd>{c.value}</dd></Fragment>)}</dl>
            </section>
            <section className="ccard">
              <div className="cch"><div><h3>Pending & overdue</h3><p>Alerts past their SLA (FR-CASE-0146). Open one to work it.</p></div></div>
              {d.overdueList.length ? (
                <div className="scrollx"><table className="tbl"><thead><tr><th>Alert</th><th>Customer</th><th className="num">Overdue</th></tr></thead>
                  <tbody>{d.overdueList.map((o: any) => <tr key={o.id} className="clickable" onClick={() => nav(`/alerts/${o.id}`)}><td className="mono small">{o.id}</td><td>{o.customer}<div className="small muted">{o.category} · {o.assigned ?? 'unassigned'}</div></td><td className="num" style={{ color: 'var(--au-red-700)', fontWeight: 600 }}>+{o.overdueH}h</td></tr>)}</tbody></table></div>
              ) : <Empty icon="check">Nothing is overdue.</Empty>}
            </section>
          </div>
          <section className="ccard">
            <div className="cch"><div><h3>Financial impact across visible cases</h3><p>Attempted and successful amounts, losses and recoveries.</p></div></div>
            <KpiRow cols={5}>{([['Attempted', d.financial.attempted, 'target'], ['Successful', d.financial.successful, 'alert'], ['Gross loss', d.financial.gross, 'trend'], ['Recovered', d.financial.recovery, 'cycle'], ['Net loss', d.financial.net, 'wallet']] as const).map(([l, v, i]) => <Kpi key={l} label={l} value={fmtAed(v)} icon={i} />)}</KpiRow>
          </section>
          <AiAssist surface="dashboard" />
        </>
      )}
    </>
  )
}

const shortDay = (s: string) => { const t = new Date(s); return isNaN(t.getTime()) ? s : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) }

function Panel({ title, note, view, rows, cols, name, children, onRow, tools }: { title: ReactNode; note?: ReactNode; view: 'chart' | 'table'; rows: any[]; cols: [string, string][]; name: string; children: ReactNode; onRow?: () => void; tools?: ReactNode }) {
  return (
    <section className="ccard">
      <div className="cch"><div><h3>{title}</h3>{note && <p>{note}</p>}</div><div className="row" style={{ gap: 6 }}>{tools}<button className="btn btn-sm btn-ghost" onClick={() => exportXlsx(rows.map((r) => Object.fromEntries(cols.map(([k, l]) => [l, r[k]]))), name)}>Export</button></div></div>
      {!rows.length ? <Empty icon="search">No data for these filters.</Empty> : view === 'chart'
        ? children
        : <div className="scrollx"><table className="tbl"><thead><tr>{cols.map(([, l]) => <th key={l}>{l}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i} className={onRow ? 'clickable' : ''} onClick={onRow}>{cols.map(([k]) => <td key={k}>{r[k]}</td>)}</tr>)}</tbody></table></div>}
    </section>
  )
}

/** Cases by risk category: L1 bars; click one to see its L2 sub-categories. The table view lists both levels. */
function RiskPanel({ view, l1Rows, l2Rows }: { view: 'chart' | 'table'; l1Rows: { name: string; value: number }[]; l2Rows: { l1: string; name: string; value: number }[] }) {
  const [l1, setL1] = useState<string | null>(null)
  const sub = l1 ? l2Rows.filter((r) => r.l1 === l1) : []
  const rows = l2Rows.map((r) => ({ 'Risk category (L1)': r.l1, 'Sub-category (L2)': r.name, Cases: r.value }))
  const drill = l1 && view === 'chart'
  return (
    <section className="ccard">
      <div className="cch">
        <div><h3>{drill ? <>Cases by risk category: {l1} › L2</> : 'Cases by risk category (L1 → L2)'}</h3><p>{drill ? `${sub.reduce((n, r) => n + r.value, 0)} cases in ${l1}, by sub-category (L2).` : 'Open a category to see its sub-categories (L2).'}</p></div>
        <div className="row" style={{ gap: 6 }}>{drill && <button className="btn btn-sm" onClick={() => setL1(null)}>Back to L1</button>}<button className="btn btn-sm btn-ghost" onClick={() => exportXlsx(rows, 'cases-risk-l1-l2')}>Export</button></div>
      </div>
      {!l1Rows.length ? <Empty icon="search">No data for these filters.</Empty> : view === 'chart' ? (
        drill ? <BarList rows={sub.map((r) => ({ label: r.name, value: r.value }))} /> : <BarList rows={l1Rows.map((r) => ({ label: r.name, value: r.value, onClick: () => setL1(r.name) }))} />
      ) : (
        <div className="scrollx">
          <table className="tbl"><thead><tr><th>Risk category (L1)</th><th>Sub-category (L2)</th><th className="num">Cases</th></tr></thead>
            <tbody>{l1Rows.map((g) => (
              <Fragment key={g.name}>
                <tr className="risk-l1"><td colSpan={2}><b>{g.name}</b></td><td className="num"><b>{g.value}</b></td></tr>
                {l2Rows.filter((r) => r.l1 === g.name).map((r) => <tr key={r.name}><td /><td>{r.name}</td><td className="num">{r.value}</td></tr>)}
              </Fragment>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  )
}

const Meter = ({ pct }: { pct: number }) => (
  <div className={`meter${pct < 30 ? ' low' : ''}`}><div className="mt-t"><div className="mt-b" style={{ width: `${pct}%` }} /></div><span>{pct}%</span></div>
)
