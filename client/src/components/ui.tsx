import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import * as XLSX from 'xlsx'
import { Icon, type IconName } from '../aureon/aureon-ui'
import { activeQuick, QuickPanel, quickTag, type QuickFilters } from './KpiFilters'

// ---------- Toasts ----------
type Toast = { id: number; msg: string; err?: boolean }
const ToastCtx = createContext<(msg: string, err?: boolean) => void>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const push = useCallback((msg: string, err?: boolean) => {
    const id = Date.now() + Math.random()
    setItems((x) => [...x, { id, msg, err }])
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), err ? 7000 : 3500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status">{items.map((t) => <div key={t.id} className={`toast ${t.err ? 'err' : ''}`}><Icon name={t.err ? 'alert' : 'check'} small /><span>{t.msg}</span></div>)}</div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

// ---------- Formatting ----------
export const fmtAed = (n: unknown) => `AED ${Number(n ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
export const fmtNum = (n: unknown) => Number(n ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })
export const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '–')
export const fmtDateTime = (s?: string | null) => (s ? new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–')
export function fmtDur(ms: number) {
  if (!ms || ms < 0) return '0m'
  const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24)
  return d ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m}m`
}
export const initials = (name?: string) => (name ?? '?').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()

// ---------- Small components (Aureon UI markup) ----------
/** Aureon card. `pad={false}` for a table or list that runs to the card edges. */
export function Card({ title, actions, children, pad = true, className = '', id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; pad?: boolean; className?: string; id?: string }) {
  return (
    <section className={`card${pad ? '' : ' flush'} ${className}`} id={id}>
      {(title || actions) && <div className="card-head row between">{title ? <h2>{title}</h2> : <span />}{actions && <div className="row">{actions}</div>}</div>}
      {children}
    </section>
  )
}

/** Aureon pill. Colour is status only: ok green, warn amber, bad red, blue in progress; violet and grey for categories. */
export type Tone = '' | 'blue' | 'ok' | 'warn' | 'bad' | 'violet' | 'orange' | 'solid' | 'accent' | 'red' | 'grey' | 'outline'
const PILL: Record<Tone, string> = { '': '', blue: 'blue', ok: 'ok', warn: 'warn', bad: 'bad', violet: 'violet', orange: 'warn', solid: 'blue', accent: 'violet', red: 'bad', grey: '', outline: '' }
export function Badge({ children, tone = '' }: { children: ReactNode; tone?: Tone }) {
  return <span className={`pill ${PILL[tone]}`}>{children}</span>
}

const STATUS_TONE: Record<string, Tone> = {
  'Yet to start': '', WIP: 'blue', 'EDD raised': 'blue', 'EDD responded': 'blue', 'Re-scheduled': '', 'Referred to FP&I': 'blue', Hold: '', Closed: 'ok',
  Draft: '', 'Submitted to FO Checker': 'blue', 'Return for re-work': 'warn', Reject: '', 'Approved and Closed (FO)': 'ok',
  'Approved for Investigation': 'blue', 'Investigation in progress': 'blue', 'Review in progress': 'blue', 'Pending Approval': 'blue',
  'Investigation Approved': 'ok', 'Final report generated and closed': 'ok', 'Case re-opened': 'violet', 'Under Investigation': 'blue',
  Open: '', Submitted: 'blue', Completed: 'ok', Pending: 'blue', Approved: 'ok', Rejected: 'bad',
}
export const StatusBadge = ({ s }: { s: string }) => <Badge tone={STATUS_TONE[s] ?? ''}>{s}</Badge>
/** Priority is a status, so it may use red, amber and green (t1, t2, t3). */
export const PriorityBadge = ({ p }: { p: string }) => <span className={`pill ${p === 'High' ? 't1' : p === 'Medium' ? 't2' : 't3'}`}>{p}</span>
export const PreventionChip = ({ c }: { c?: string | null }) => (c ? <span className={`rag ${c}`}><i />{c === 'Green' ? 'Green · allowed' : c === 'Red' ? 'Red · blocked' : 'Grey · step-up'}</span> : null)

/** Aureon KPI tile. A tile that opens nothing is plain text, not a button. */
export function Kpi({ label, value, sub, onClick, selected, tone, icon }: { label: string; value: ReactNode; sub?: ReactNode; onClick?: () => void; selected?: boolean; tone?: 'accent' | 'alarm' | 'warn'; icon?: IconName }) {
  const t = tone === 'alarm' ? 'red' : tone === 'warn' ? 'amber' : 'blue'
  const inner = <><div className={`tile ${t}`}><Icon name={icon ?? (tone === 'alarm' ? 'clock' : 'list')} /></div><div><div className="l">{label}</div><div className="v">{value}</div>{sub && <div className="ks">{sub}</div>}</div></>
  return onClick
    ? <button type="button" className={`kpi kbtn${selected ? ' selected' : ''}`} onClick={onClick}>{inner}</button>
    : <div className="kpi">{inner}</div>
}
/** A row of KPI tiles (Aureon dashboard tiles, six across by default). */
export const KpiRow = ({ children, cols }: { children: ReactNode; cols?: number }) => (
  <div className="exdash kpi-row"><div className="kpis dk" style={cols ? ({ '--kcols': cols } as CSSProperties) : undefined}>{children}</div></div>
)

/** `auto`: the value was filled by the rules-based auto-fill and is not yet checked (highlighted, source in the tooltip). */
export function Field({ label, req, children, hint, auto }: { label: string; req?: boolean; children: ReactNode; hint?: ReactNode; auto?: { source: string } }) {
  // Tie the label to its control (screen readers, and label-based selectors in the automated UI tests).
  const autoId = useId()
  const single = isValidElement(children) && ((typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type)) || children.type === Select)
  const id = single ? ((children.props as any).id ?? autoId) : undefined
  return (
    <div className={`field fld ${auto ? 'auto' : ''}`} title={auto ? `Auto-filled from: ${auto.source}. Check it, then edit it or click "Mark as checked".` : undefined}>
      <label htmlFor={id}>{label}{req && <b className="req"> *</b>}{auto && <span className="auto-tag">AUTO</span>}</label>
      {single ? cloneElement(children as ReactElement<any>, { id }) : children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  )
}

export function Select({ value, onChange, options, placeholder = 'Select…', disabled, id }: { value: any; onChange: (v: string) => void; options: (string | { value: string; label: string })[]; placeholder?: string; disabled?: boolean; id?: string }) {
  return (
    <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      <option value="">{placeholder}</option>
      {options.map((o) => typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

/** `look="tab"`: Aureon tabs that switch what the page shows. `look="seg"`: a segmented control for quick filters. */
export function Tabs({ tabs, value, onChange, look = 'tab', label }: { tabs: { id: string; label: ReactNode }[]; value: string; onChange: (id: string) => void; look?: 'tab' | 'seg'; label?: string }) {
  if (look === 'seg') return <div className="seg" role="group" aria-label={label}>{tabs.map((t) => <button key={t.id} type="button" className={t.id === value ? 'on' : undefined} aria-pressed={t.id === value} onClick={() => onChange(t.id)}>{t.label}</button>)}</div>
  return <div className="tabs" role="tablist" aria-label={label}>{tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={t.id === value} className={`tab ${t.id === value ? 'on' : ''}`} onClick={() => onChange(t.id)}>{t.label}</button>)}</div>
}

export function Modal({ title, onClose, children, footer, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  // Escape closes the pop-up (as does a click on the dimmed background or the close button).
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal>
        <div className="modal-head"><h2>{title}</h2><button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

/** Panel that slides in from the right over the page; Escape, the close button or a click on the dimmed area closes it. */
export function Drawer({ title, label, onClose, children, footer }: { title: ReactNode; label: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return createPortal(
    <div className="drawer-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal aria-label={label}>
        <div className="modal-head"><h2>{title}</h2><button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </aside>
    </div>,
    document.body,
  )
}

export const Empty = ({ children, icon = 'inbox' }: { children: ReactNode; icon?: IconName }) => <div className="empty sm"><Icon name={icon} /><b>{children}</b></div>
export const Loading = () => <div className="empty sm loading"><span>Loading…</span></div>
export const ErrorBox = ({ error }: { error: any }) => <p className="callout red">{error?.message ?? String(error)}</p>

export function exportXlsx(rows: Record<string, unknown>[], name: string) {
  const ws = XLSX.utils.json_to_sheet(rows)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 30))
  XLSX.writeFile(wb, `${name}.xlsx`)
}

// ---------- Data table: sort, per-column filter, selection, export (FR-LP-007, 015, 017) ----------
export interface Col<T> { key: string; label: string; render?: (r: T) => ReactNode; value?: (r: T) => unknown; sortable?: boolean; filter?: boolean; width?: number }
export function DataTable<T extends Record<string, any>>({ cols, rows, onRow, selectable, selected, onSelect, exportName, rowClass, empty = 'Nothing here.', maxHeight, quick }: {
  cols: Col<T>[]; rows: T[]; onRow?: (r: T) => void; selectable?: boolean; selected?: Set<string>; onSelect?: (s: Set<string>) => void
  exportName?: string; rowClass?: (r: T) => string; empty?: ReactNode; maxHeight?: number
  /** List filters (stage, priority, …): the one "Filters" button then opens them instead of the per-column text filters. */
  quick?: QuickFilters
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [showFilters, setShowFilters] = useState(false)
  const val = (c: Col<T>, r: T) => (c.value ? c.value(r) : r[c.key])
  const view = useMemo(() => {
    let out = rows.filter((r) => cols.every((c) => !filters[c.key] || String(val(c, r) ?? '').toLowerCase().includes(filters[c.key].toLowerCase())))
    if (sort) {
      const c = cols.find((x) => x.key === sort.key)!
      out = [...out].sort((a, b) => {
        const x = val(c, a), y = val(c, b)
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''))) * sort.dir
      })
    }
    return out
  }, [rows, cols, sort, filters])
  const allOn = selectable && view.length > 0 && view.every((r) => selected?.has(r.id))
  const on = activeQuick(quick)
  const used = quick ? on.length : Object.values(filters).filter(Boolean).length
  return (
    <div className="dt">
      <div className="dt-bar fx-row">
        <button type="button" className={`fx-btn${showFilters ? ' on' : ''}`} aria-expanded={showFilters} onClick={() => setShowFilters((x) => !x)}><Icon name="filter" small />{quick ? 'Filters' : showFilters ? 'Hide filters' : 'Column filters'}{used > 0 && <span className="fx-n">{used}</span>}<Icon name="chevron-down" small /></button>
        {quick && on.length > 0 && (
          <div className="fx-chips inl">
            {on.map((f) => <span key={f.key} className="fx-chip">{quickTag(f, quick.value[f.key])}<button type="button" aria-label={`Remove filter ${f.label}`} onClick={() => quick.onChange({ ...quick.value, [f.key]: undefined })}><Icon name="close" small /></button></span>)}
            <button type="button" className="link fx-clear" onClick={() => quick.onChange({})}>Clear all</button>
          </div>
        )}
        {exportName && <button type="button" className="fx-btn" onClick={() => exportXlsx(view.map((r) => Object.fromEntries(cols.map((c) => [c.label, val(c, r) as any]))), exportName)}><Icon name="download" small />Export to Excel</button>}
        <span className="fx-count">{view.length} of {rows.length} row{rows.length === 1 ? '' : 's'}</span>
      </div>
      {quick && showFilters && <div className="dt-quick"><QuickPanel q={quick} /></div>}
      <div className="scrollx" style={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}>
        <table className="tbl reg2">
          <thead style={maxHeight ? { position: 'sticky', top: 0, zIndex: 1 } : undefined}>
            <tr>
              {selectable && <th style={{ width: 34 }}><input type="checkbox" checked={!!allOn} onChange={() => onSelect?.(allOn ? new Set() : new Set(view.map((r) => r.id)))} aria-label="Select all" /></th>}
              {cols.map((c) => (
                <th key={c.key} className={c.sortable !== false ? 'sortable' : ''} style={{ width: c.width }} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                  onClick={() => c.sortable !== false && setSort((s) => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: 1 }))}>
                  {c.label}{sort?.key === c.key && <span className={`sortmark${sort.dir === 1 ? ' up' : ''}`}><Icon name="chevron-down" small /></span>}
                </th>
              ))}
            </tr>
            {showFilters && !quick && (
              <tr className="filterrow">
                {selectable && <th />}
                {cols.map((c) => <th key={c.key}>{c.filter !== false && <input className="input" value={filters[c.key] ?? ''} onChange={(e) => setFilters((f) => ({ ...f, [c.key]: e.target.value }))} placeholder="Filter" aria-label={`Filter ${c.label}`} />}</th>)}
              </tr>
            )}
          </thead>
          <tbody>
            {view.map((r) => (
              <tr key={r.id} className={`${onRow ? 'clickable' : ''} ${selected?.has(r.id) ? 'sel' : ''} ${rowClass?.(r) ?? ''}`} onClick={() => onRow?.(r)}>
                {selectable && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!selected?.has(r.id)} onChange={() => { const s = new Set(selected); s.has(r.id) ? s.delete(r.id) : s.add(r.id); onSelect?.(s) }} aria-label={`Select ${r.id}`} /></td>}
                {cols.map((c) => <td key={c.key}>{c.render ? c.render(r) : (val(c, r) as ReactNode) ?? '–'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {!view.length && <Empty icon={used ? 'search' : 'inbox'}>{empty}</Empty>}
      </div>
    </div>
  )
}

/** The app's standard yes/no confirmation pop-up (used instead of the browser's native confirm box). */
export function ConfirmModal({ title, message, confirm, tone = 'primary', onClose, onConfirm }: { title: string; message: ReactNode; confirm: string; tone?: 'primary' | 'accent' | 'danger'; onClose: () => void; onConfirm: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className={`btn btn-${tone}`} disabled={busy} autoFocus onClick={async () => { setBusy(true); try { await onConfirm() } finally { setBusy(false) } }}>{confirm}</button></>}>
      <div className="small">{message}</div>
    </Modal>
  )
}

/** Small reusable comment + confirm modal for routing actions (FR-CASE-084: comment on every routing action). */
export function CommentModal({ title, label = 'Comment', confirm, tone = 'primary', onClose, onConfirm, children, initial }: { title: string; label?: string; confirm: string; tone?: 'primary' | 'accent' | 'danger'; onClose: () => void; initial?: string; onConfirm: (comment: string) => unknown; children?: ReactNode }) {
  const [c, setC] = useState(initial ?? '')
  const [busy, setBusy] = useState(false)
  const drafted = !!initial && c === initial
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className={`btn btn-${tone}`} disabled={!c.trim() || busy} onClick={async () => { setBusy(true); try { await onConfirm(c) } finally { setBusy(false) } }}>{busy ? 'Working…' : confirm}</button></>}>
      <div className="stack">
        {children}
        <Field label={label} req auto={drafted ? { source: 'drafted by the system from the case data; edit it before confirming' } : undefined}><textarea value={c} onChange={(e) => setC(e.target.value)} autoFocus placeholder="Required on every routing action" /></Field>
        {drafted && <div className="small muted">Drafted from the case data. Replace anything in &lt;angle brackets&gt; and adjust the wording before confirming.</div>}
      </div>
    </Modal>
  )
}
