/** FR-LP-013: KPI section; clicking a KPI filters the table below. */
export type KpiSet = { assignment: Record<string, number>; status: Record<string, number>; priority: Record<string, number>; age: Record<string, number>; srType: Record<string, number>; overdue: number }
export type KpiFilter = { assigned?: string; status?: string; priority?: string; age?: string; srType?: string }

export function KpiFilters({ kpis, value, onChange }: { kpis?: KpiSet; value: KpiFilter; onChange: (v: KpiFilter) => void }) {
  if (!kpis) return null
  const toggle = (k: keyof KpiFilter, v: string) => onChange({ ...value, [k]: value[k] === v ? undefined : v })
  const group = (title: string, k: keyof KpiFilter, entries: [string, number, string?][]) => (
    <div className="fld">
      <span className="flbl kpi-label" style={{ display: 'block', marginBottom: 6 }}>{title}</span>
      <div className="chips" role="group" aria-label={title}>
        {entries.map(([label, n, v]) => {
          const on = value[k] === (v ?? label)
          return <button key={label} type="button" aria-pressed={on} className={`chip${on ? ' on' : ''}`} onClick={() => toggle(k, v ?? label)}>{label}<small>{n}</small></button>
        })}
      </div>
    </div>
  )
  const active = Object.values(value).some(Boolean)
  return (
    <section className="card kfilters" aria-label="KPI filters">
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 14 }}>
        {group('Assignment', 'assigned', [['Unassigned', kpis.assignment.Unassigned, 'no'], ['Assigned', kpis.assignment.Assigned, 'yes']])}
        {group('By priority', 'priority', Object.entries(kpis.priority) as [string, number][])}
        {group('By age', 'age', Object.entries(kpis.age) as [string, number][])}
        {group('By SR type', 'srType', Object.entries(kpis.srType) as [string, number][])}
        <div style={{ gridColumn: '1 / -1' }}>{group('By stage', 'status', Object.entries(kpis.status) as [string, number][])}</div>
      </div>
      {(kpis.overdue > 0 || active) && (
        <div className="row" style={{ marginTop: 12 }}>
          {kpis.overdue > 0 && <span className="pill bad">{kpis.overdue} overdue (SLA breached)</span>}
          <span className="spacer" />
          {active && <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange({})}>Clear KPI filter</button>}
        </div>
      )}
    </section>
  )
}
