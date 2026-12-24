/**
 * FR-LP-013, simplified: the list counts behind one "Filters" button on the table bar. The panel has one drop-down per
 * group (each option shows how many rows it would match), and every active filter shows as a removable tag.
 */
export type KpiSet = { assignment: Record<string, number>; status: Record<string, number>; priority: Record<string, number>; age: Record<string, number>; srType: Record<string, number>; overdue: number }
export type KpiFilter = { assigned?: string; status?: string; priority?: string; age?: string; srType?: string; overdue?: string }

export type QuickField = { key: keyof KpiFilter; label: string; all: string; options: { value: string; label: string; n: number }[] }
export type QuickFilters = { fields: QuickField[]; value: KpiFilter; onChange: (v: KpiFilter) => void }

const opts = (rec: Record<string, number> = {}) => Object.entries(rec).map(([k, n]) => ({ value: k, label: k, n }))

/** The filter drop-downs for a list, built from the counts the server returns with it. */
export function kpiFields(kpis: KpiSet | undefined, unassigned = 'Unassigned'): QuickField[] {
  if (!kpis) return []
  return [
    { key: 'status', label: 'Stage', all: 'All stages', options: opts(kpis.status) },
    { key: 'priority', label: 'Priority', all: 'All priorities', options: opts(kpis.priority) },
    { key: 'age', label: 'Age', all: 'Any age', options: opts(kpis.age) },
    { key: 'assigned', label: 'Assignment', all: 'Assigned or not', options: [{ value: 'yes', label: 'Assigned', n: kpis.assignment.Assigned ?? 0 }, { value: 'no', label: unassigned, n: kpis.assignment.Unassigned ?? 0 }] },
    { key: 'srType', label: 'SR type', all: 'All SR types', options: opts(kpis.srType) },
    { key: 'overdue', label: 'Time limit', all: 'On time or overdue', options: [{ value: '1', label: 'Overdue only', n: kpis.overdue }] },
  ]
}

export const activeQuick = (q?: QuickFilters) => (q ? q.fields.filter((f) => q.value[f.key]) : [])
/** What an active filter reads as in its tag, e.g. "Priority: High". */
export const quickTag = (f: QuickField, v?: string) => `${f.label}: ${f.options.find((o) => o.value === v)?.label ?? v}`

/** The panel the "Filters" button opens. A filter whose value is not in this list any more stays selectable, so it can be cleared. */
export function QuickPanel({ q }: { q: QuickFilters }) {
  return (
    <div className="fx-panel" role="group" aria-label="Filters">
      {q.fields.map((f) => {
        const cur = q.value[f.key] ?? ''
        const missing = cur && !f.options.some((o) => o.value === cur)
        return (
          <div className="fld" key={f.key}>
            <label htmlFor={`qf-${f.key}`}>{f.label}</label>
            <select id={`qf-${f.key}`} value={cur} onChange={(e) => q.onChange({ ...q.value, [f.key]: e.target.value || undefined })}>
              <option value="">{f.all}</option>
              {f.options.map((o) => <option key={o.value} value={o.value}>{o.label} ({o.n})</option>)}
              {missing && <option value={cur}>{cur} (0)</option>}
            </select>
          </div>
        )
      })}
    </div>
  )
}
