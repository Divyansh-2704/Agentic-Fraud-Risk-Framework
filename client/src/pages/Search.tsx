import { useNavigate, useSearchParams } from 'react-router-dom'
import { canOpen } from '../../../shared/src/index'
import { useApi } from '../api'
import { useMe } from '../components/Layout'
import { Card, DataTable, Loading } from '../components/ui'
import { alertCols } from './AlertQueue'
import { caseCols } from './CaseList'

/** FR-LP-011: global keyword search across alerts and cases, live and history. */
export function SearchPage() {
  const [sp] = useSearchParams()
  const nav = useNavigate()
  const me = useMe()
  // Only the lists this role works on: an FP&I user sees cases, an alerts-only analyst sees alerts.
  const withAlerts = canOpen(me, 'alerts') || canOpen(me, 'prevention'), withCases = canOpen(me, 'cases') || canOpen(me, 'whistleblower')
  const q = sp.get('q') ?? ''
  const enc = encodeURIComponent(q)
  const al = useApi<any>(withAlerts ? `/alerts?scope=live&q=${enc}` : null), ah = useApi<any>(withAlerts ? `/alerts?scope=history&q=${enc}` : null)
  const cl = useApi<any>(withCases ? `/cases?scope=live&q=${enc}` : null), ch = useApi<any>(withCases ? `/cases?scope=history&q=${enc}` : null)
  if (al.isLoading || cl.isLoading) return <Loading />
  const alerts = [...(al.data?.rows ?? []), ...(ah.data?.rows ?? [])]
  const cases = [...(cl.data?.rows ?? []), ...(ch.data?.rows ?? [])]
  return (
    <>
      <div className="page-head"><div><div className="crumbs">Global search</div><h1>Results for “{q}”</h1><p>{[withCases && `${cases.length} case(s)`, withAlerts && `${alerts.length} alert(s)`].filter(Boolean).join(' and ')}, including history. Fuzzy matching tolerates small typos.</p></div></div>
      <div className="stack">
        {withCases && <Card title={`Cases (${cases.length})`} pad={false}><DataTable rows={cases} cols={caseCols} onRow={(c) => nav(`/cases/${c.id}`)} exportName="search-cases" /></Card>}
        {withAlerts && <Card title={`Alerts (${alerts.length})`} pad={false}><DataTable rows={alerts} cols={alertCols} onRow={(a) => nav(`/alerts/${a.id}`)} exportName="search-alerts" /></Card>}
      </div>
    </>
  )
}
