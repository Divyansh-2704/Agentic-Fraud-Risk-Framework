import { Icon } from './icons'
import { useStored } from './Layout'

export type Section = { id: string; label: string; group?: string; badge?: number | string }

/**
 * Left section list of a workspace (alert or case). Each entry opens only its own section.
 * Group headings (amber label + divider) fold open or closed; the open section always stays visible.
 * The whole list collapses to a slim strip; the parent puts `sp-collapsed` on the grid when it does.
 */
export function SectionNav({ label, sections, active, onSelect, collapsed, onToggle }: {
  label: string; sections: Section[]; active: string; onSelect: (id: string) => void; collapsed: boolean; onToggle: () => void
}) {
  const [folded, setFolded] = useStored<string[]>(`ws.sections.folded.${label}`, [])
  const groups = [...new Set(sections.map((s) => s.group ?? ''))]
  const toggle = (g: string) => setFolded(folded.includes(g) ? folded.filter((x) => x !== g) : [...folded, g])
  const item = (s: Section) => (
    <button key={s.id} type="button" className={`sp ${active === s.id ? 'on' : ''}`} aria-current={active === s.id ? 'true' : undefined} onClick={() => onSelect(s.id)}>
      <span>{s.label}</span>
      <span className="sp-end">{s.badge ? <span className="badge badge-outline">{s.badge}</span> : null}<span className="sp-arrow" aria-hidden="true"><Icon name="chevron" size={14} /></span></span>
    </button>
  )
  return (
    <nav className={`sidepanel card card-pad${collapsed ? ' collapsed' : ''}`} aria-label={label}>
      <button type="button" className="sp-toggle" onClick={onToggle} aria-expanded={!collapsed} title={collapsed ? 'Show sections' : 'Hide sections'}>
        <Icon name={collapsed ? 'expand' : 'collapse'} size={18} />{!collapsed && <span>Sections</span>}
      </button>
      {!collapsed && groups.map((g) => {
        const items = sections.filter((s) => (s.group ?? '') === g)
        if (!g) return <div key="_" className="sp-items">{items.map(item)}</div>
        const open = !folded.includes(g)
        // A folded group still shows its open section, so the current place is never hidden.
        const shown = open ? items : items.filter((s) => s.id === active)
        return (
          <div key={g} className="sp-section" role="group" aria-label={g}>
            <button type="button" className="sp-group" aria-expanded={open} aria-label={`Group: ${g}`} title={open ? `Fold ${g}` : `Show ${g}`} onClick={() => toggle(g)}>
              <span className="sp-group-label">{g}</span>
              <span className="sp-rule" aria-hidden="true" />
              {!open && <span className="sp-group-count">{items.length}</span>}
              <span className={`sp-chev${open ? ' open' : ''}`} aria-hidden="true"><Icon name="chevron" size={13} /></span>
            </button>
            {shown.length > 0 && <div className="sp-items">{shown.map(item)}</div>}
          </div>
        )
      })}
    </nav>
  )
}
