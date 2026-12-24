import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { canOpen, ROLES, type Section } from '../../../shared/src/index'
import { useApi } from '../api'
import { Icon, StageFlow, type IconName, type TileTone } from '../aureon/aureon-ui'
import { hasRole, useMe } from '../components/Layout'
import { fmtAed, fmtDur, StatusBadge } from '../components/ui'

/** FR-LP-01: landing page with sections for Alerts, Fraud cases and Reports & dashboards; content follows access rights (FR-LP-02). */
export function Home() {
  const me = useMe()
  const nav = useNavigate()
  // Only what this person's role works on: no alert tiles for FP&I, no fraud-case tiles for HR, and so on.
  const may = (s: Section) => canOpen(me, s)
  const doesAlerts = may('alerts'), doesCases = may('cases') || may('whistleblower')
  const casesPath = may('cases') ? '/cases' : '/whistleblower'
  const casesName = may('cases') ? 'fraud cases' : 'whistleblower cases'
  const myAlerts = useApi<any>(doesAlerts ? '/alerts?scope=live&mine=1' : null)
  const myCases = useApi<any>(doesCases ? '/cases?scope=live&view=mine' : null)
  const pool = useApi<any>(doesCases ? '/cases?scope=live&view=pool' : null)
  const dash = useApi<any>('/dashboard')
  const c = useApi<any>('/process-counts', { refetchInterval: 30000 }).data ?? {}
  const k = dash.data?.kpis
  const [pick, setTab] = useState<'alerts' | 'cases'>('alerts')
  const tab = !doesAlerts ? 'cases' : !doesCases ? 'alerts' : pick
  const alerts: any[] = myAlerts.data?.rows ?? []
  const cases: any[] = [...(myCases.data?.rows ?? []), ...(pool.data?.rows ?? [])]
  const n = (v: unknown) => (v ?? '…') as string | number
  const tiles = ([
    { label: 'My open alerts', value: n(myAlerts.data?.rows.length), icon: 'bell', tone: 'blue', hot: alerts.length > 0, to: '/alerts', show: doesAlerts },
    { label: 'My cases', value: n(myCases.data?.rows.length), icon: 'folder', tone: 'violet', to: casesPath, show: doesCases },
    { label: 'Waiting in my pool', value: n(pool.data?.rows.length), icon: 'inbox', tone: 'gray', to: casesPath, show: doesCases },
    { label: 'Overdue alerts', value: n(k?.overdueAlerts), icon: 'clock', tone: 'red', to: may('dashboards') ? '/dashboards' : '/alerts', show: doesAlerts || may('dashboards') },
    { label: 'Held transactions', value: n(k?.heldTxns), icon: 'lock', tone: 'amber', to: '/prevention', show: may('prevention') },
    { label: 'Net loss (visible cases)', value: k ? fmtAed(k.netLossAed) : '…', icon: 'wallet', tone: 'gray', to: '/dashboards', note: k ? `Recovered ${fmtAed(k.recoveredAed)}` : undefined, show: may('dashboards') },
  ] as { label: string; value: string | number; icon: IconName; tone: TileTone; hot?: boolean; to: string; note?: string; show: boolean }[]).filter((t) => t.show)
  const r = me.roles as string[]
  const stages = [
    { label: 'Alert queue', icon: 'inbox' as IconName, count: n(c.queue), note: 'Waiting for an analyst', mine: hasRole(me, 'FO_ANALYST', 'GOVERNANCE', 'HR'), onClick: () => nav('/alerts'), section: 'alerts' as Section },
    { label: 'Being worked', icon: 'activity' as IconName, count: n(c.working), note: 'Analyst deciding', mine: hasRole(me, 'FO_ANALYST', 'GOVERNANCE', 'HR'), onClick: () => nav('/alerts'), section: 'alerts' as Section },
    { label: 'Maker', icon: 'file-plus' as IconName, count: n(c.maker), note: 'Case being prepared', mine: r.includes('FO_MAKER'), onClick: () => nav('/cases'), section: 'cases' as Section },
    { label: 'Checker', icon: 'shield-check' as IconName, count: n(c.checker), note: 'Waiting for approval', mine: r.includes('FO_CHECKER'), onClick: () => nav('/cases'), section: 'cases' as Section },
    { label: 'Investigation', icon: 'search' as IconName, count: n(c.investigator), note: 'FP&I investigating', mine: r.includes('FPI_INVESTIGATOR'), onClick: () => nav('/cases'), section: 'cases' as Section },
    { label: 'Review', icon: 'clipboard-check' as IconName, count: c.reviewer === undefined ? '…' : (c.reviewer ?? 0) + (c.approver ?? 0), note: 'Reviewer and approver', mine: r.includes('FPI_REVIEWER') || r.includes('FPI_APPROVER'), onClick: () => nav('/cases'), section: 'cases' as Section },
    { label: 'Post-closure', icon: 'archive' as IconName, count: n(c.postTasks), note: 'Recovery and reporting tasks', onClick: () => nav('/post-closure'), section: 'postClosure' as Section },
  ].filter((x) => may(x.section))
  return (
    <>
      <div className="row between">
        <div className="ph">
          <h1>Welcome back, {me.name.split(' ')[0]}!</h1>
          <p>Detect, decide and close fraud in one controlled workflow. Signed in as <b>{me.roles.map((x) => ROLES[x]).join(', ')}</b> · entities {me.entities.join(', ')} (Chinese wall applies).</p>
        </div>
        <div className="row">
          <Link to="/process" className="btn">View the end-to-end process</Link>
          {doesAlerts ? <Link to="/alerts" className="btn btn-accent">Open alert queue</Link> : doesCases ? <Link to={casesPath} className="btn btn-accent">Open {casesName}</Link> : null}
        </div>
      </div>

      <div className="otiles six">
        {tiles.map((t) => (
          <button key={t.label} type="button" className={`otile${t.hot ? ' hot' : ''}`} onClick={() => nav(t.to)}>
            <span className={`tile ${t.tone}`}><Icon name={t.icon} /></span>
            <span><span className="l">{t.label}</span><span className="v">{t.value}</span>{t.note && <span className="tnote">{t.note}</span>}</span>
          </button>
        ))}
      </div>

      {stages.length > 0 && <section className="card">
        <h2>Where the work sits</h2>
        <p className="muted" style={{ margin: '2px 0 14px' }}>Live counts at each step, from a rule firing to post-closure. Highlighted steps are yours.</p>
        <StageFlow stages={stages} />
      </section>}

      {(doesAlerts || doesCases) && <section className="card wbk" style={{ padding: 0 }}>
        <div className="wbtabs" role="tablist" aria-label="Your work">
          {doesAlerts && <button type="button" role="tab" aria-selected={tab === 'alerts'} className={`wbtab${tab === 'alerts' ? ' on' : ''}`} onClick={() => setTab('alerts')}><span>Stage A · Alerts</span><span className={`wbc${tab === 'alerts' ? ' hot' : ''}`}>{alerts.length}</span></button>}
          {doesCases && <button type="button" role="tab" aria-selected={tab === 'cases'} className={`wbtab${tab === 'cases' ? ' on' : ''}`} onClick={() => setTab('cases')}><span>Stage B · {may('cases') ? 'Fraud cases' : 'Whistleblower cases'}</span><span className={`wbc${tab === 'cases' ? ' hot' : ''}`}>{cases.length}</span></button>}
        </div>
        {tab === 'alerts' ? (
          <div role="tabpanel">
            <div className="wbhead"><p className="muted">Alerts assigned to you (FAMS), newest first.</p><Link to="/alerts" className="link wball">Open alert queue <Icon name="arrow-right" small /></Link></div>
            {alerts.length ? (
              <ul className="wbl">
                {alerts.slice(0, 6).map((a) => (
                  <li key={a.id} className="wbr">
                    <span className={`wbi${a.priority === 'High' ? ' hi' : ''}`} aria-hidden="true"><Icon name={a.category === 'Prevention' ? 'shield' : 'bell'} small /></span>
                    <div className="wbm"><div className="wbt"><b>{a.customer_name}</b><span className="mono muted">{a.id}</span></div><div className="wbs">{a.rule_name} · {a.priority} priority</div></div>
                    <div className="wbx"><StatusBadge s={a.status} /><span className={`pill${a.overdue ? ' bad' : ''}`}>{fmtDur(a.tat_ms)}</span><button type="button" className="btn btn-sm" onClick={() => nav(`/alerts/${a.id}`)}>Open</button></div>
                  </li>
                ))}
              </ul>
            ) : <div className="empty sm"><Icon name="inbox" /><b>No alerts assigned to you</b><span>Pick up alerts from the queue to start working.</span></div>}
          </div>
        ) : (
          <div role="tabpanel">
            <div className="wbhead"><p className="muted">Cases assigned to you, then cases waiting in your pool (FCMS).</p><Link to={casesPath} className="link wball">Open {casesName} <Icon name="arrow-right" small /></Link></div>
            {cases.length ? (
              <ul className="wbl">
                {cases.slice(0, 6).map((x) => (
                  <li key={x.id} className="wbr">
                    <span className="wbi" aria-hidden="true"><Icon name="folder" small /></span>
                    <div className="wbm"><div className="wbt"><b>{x.customer_name ?? 'No customer yet'}</b><span className="mono muted">{x.id}</span></div><div className="wbs">{x.assigned_name ? `Assigned to ${x.assigned_name}` : 'In pool'} · {x.risk_l1 ?? 'Unclassified'}</div></div>
                    <div className="wbx"><StatusBadge s={x.status} /><span className={`pill${x.overdue ? ' bad' : ''}`}>{fmtDur(x.tat_ms)}</span><button type="button" className="btn btn-sm" onClick={() => nav(`/cases/${x.id}`)}>Open</button></div>
                  </li>
                ))}
              </ul>
            ) : <div className="empty sm"><Icon name="inbox" /><b>Nothing assigned to you or waiting in your pool</b><span>New cases appear here when they reach your desk.</span></div>}
          </div>
        )}
      </section>}
    </>
  )
}
