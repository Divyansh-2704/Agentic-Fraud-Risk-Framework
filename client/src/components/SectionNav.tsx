import { Icon } from './icons'

export type Section = { id: string; label: string; group?: string; badge?: number | string }

/**
 * Left section list of a workspace (alert or case). Each entry opens only its own section.
 * The list collapses to a slim strip; the parent puts `sp-collapsed` on the grid when it does.
 */
export function SectionNav({ label, sections, active, onSelect, collapsed, onToggle }: {
  label: string; sections: Section[]; active: string; onSelect: (id: string) => void; collapsed: boolean; onToggle: () => void
}) {
  const groups = [...new Set(sections.map((s) => s.group ?? ''))]
  return (
    <nav className={`sidepanel card card-pad${collapsed ? ' collapsed' : ''}`} aria-label={label}>
      <button type="button" className="sp-toggle" onClick={onToggle} aria-expanded={!collapsed} title={collapsed ? 'Show sections' : 'Hide sections'}>
        <Icon name={collapsed ? 'expand' : 'collapse'} size={18} />{!collapsed && <span>Sections</span>}
      </button>
      {!collapsed && groups.map((g) => (
        <div key={g} role="group" aria-label={g || label}>
          {g && <div className="kpi-label" style={{ margin: '8px 12px 4px' }}>{g}</div>}
          {sections.filter((s) => (s.group ?? '') === g).map((s) => (
            <button key={s.id} type="button" className={`sp ${active === s.id ? 'on' : ''}`} aria-current={active === s.id ? 'true' : undefined} onClick={() => onSelect(s.id)}>
              <span>{s.label}</span>{s.badge ? <span className="badge badge-outline">{s.badge}</span> : null}
            </button>
          ))}
        </div>
      ))}
    </nav>
  )
}
