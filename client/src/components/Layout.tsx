import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { canOpen, ROLES, SECTION_LABEL, type Section, type User } from '../../../shared/src/index'
import { api, getSession, getUserId, signOut, useApi, viewAs } from '../api'
import { Icon, Logo, type IconName } from '../aureon/aureon-ui'

const MeCtx = createContext<User | null>(null)
export const useMe = () => useContext(MeCtx)!
export const hasRole = (u: User | null, ...r: string[]) => !!u && r.some((x) => u.roles.includes(x as any))

type NavItem = [to: string, label: string, icon: IconName, count?: number, section?: Section]
type NavGroup = { id: string; label: string; items: NavItem[] }

/** useState that is remembered in this browser (localStorage). */
export function useStored<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(key); return s === null ? initial : (JSON.parse(s) as T) } catch { return initial }
  })
  const set = (x: T) => { setV(x); try { localStorage.setItem(key, JSON.stringify(x)) } catch { /* storage off */ } }
  return [v, set]
}

/** Aureon page frame: dark sidebar with foldable groups, white top bar with search and the user menu (sign out; admin: view as). */
export function Layout({ children }: { children: ReactNode }) {
  const me = useApi<User>('/me')
  // Only the System Administrator (also while viewing as someone) may switch user without signing in.
  const adminId = getSession()?.by ?? (hasRole(me.data ?? null, 'SUPER_USER') ? me.data!.id : undefined)
  const users = useApi<User[]>(adminId ? '/users' : null)
  const counts = useApi<any>(me.data ? '/process-counts' : null, { refetchInterval: 30000 })
  const nav = useNavigate()
  const loc = useLocation()
  const c = counts.data ?? {}
  const switchUser = async (id: string) => {
    try { nav('/'); await viewAs(id) } catch (e: any) { window.alert(e.message ?? 'Could not switch user.') }
  }
  const [collapsed, setCollapsed] = useStored<boolean>('nav.collapsed', false)
  const [folded, setFolded] = useStored<string[]>('nav.folded', [])
  const [drawer, setDrawer] = useState(false)
  // Each person sees only the sections of their role (admin: everything); empty groups disappear.
  const may = (s?: Section) => !s || canOpen(me.data, s)
  const groups: NavGroup[] = ([
    { id: 'overview', label: 'Overview', items: [['/', 'Home', 'dashboard'], ['/scenarios', 'Test scenarios', 'flask', undefined, 'scenarios']] },
    { id: 'stageA', label: 'Stage A · Alerts (FAMS)', items: [['/alerts', 'Alert queue', 'bell', c.queue, 'alerts'], ['/prevention', 'Prevention desk', 'shield', undefined, 'prevention']] },
    { id: 'stageB', label: 'Stage B · Cases (FCMS)', items: [
      ['/cases', 'Fraud cases', 'folder', (c.maker ?? 0) + (c.checker ?? 0) + (c.investigator ?? 0) + (c.reviewer ?? 0) + (c.approver ?? 0), 'cases'],
      ['/whistleblower', 'Whistleblower', 'flag', c.whistleblower, 'whistleblower'], ['/post-closure', 'Post-closure', 'clipboard-check', c.postTasks, 'postClosure']] },
    { id: 'insight', label: 'Insight', items: [['/dashboards', 'Reports & dashboards', 'chart', undefined, 'dashboards'], ['/calendar', 'Calendar', 'calendar']] },
    { id: 'ai', label: 'AI agents', items: [['/agents', 'Agent hub', 'chip', undefined, 'agents']] },
    { id: 'admin', label: 'Admin', items: [['/admin/activity', 'Employee activity', 'activity', undefined, 'activity'], ['/outbox', 'Email outbox', 'mail'], ['/config', 'Configuration', 'sliders', undefined, 'config']] },
    { id: 'appendix', label: 'Appendix', items: [['/process', 'Process map', 'cycle'], ['/who-does-what', 'Who does what', 'people']] },
  ] as NavGroup[]).map((g) => ({ ...g, items: g.items.filter((i) => may(i[4])) })).filter((g) => g.items.length > 0)
  const toggleGroup = (id: string) => setFolded(folded.includes(id) ? folded.filter((g) => g !== id) : [...folded, id])
  // A new page starts at the top, and the mobile drawer closes.
  useEffect(() => { setDrawer(false); window.scrollTo(0, 0) }, [loc.pathname])
  useEffect(() => {
    if (!drawer) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false) }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [drawer])
  // The collapsed (icons only) sidebar applies on wide screens; on phones the sidebar is a full drawer.
  const mini = collapsed && !drawer
  const dashboard = loc.pathname === '/dashboards'
  return (
    <MeCtx.Provider value={me.data ?? null}>
      <div className="app">
        <div className={`shell${collapsed ? ' nav-collapsed' : ''}`}>
          <aside className={`sb sidebar${mini ? ' mini' : ''}${drawer ? ' open' : ''}`} aria-label="Main navigation">
            <div className="sbhead">
              <span className="sblogo"><Logo dark /></span>
              {!mini && <span className="sbname"><span className="sbt">Fraud Risk Framework</span><span className="sbsub">Agentic FAMS + FCMS</span></span>}
              <button type="button" className="iconbtn sbx2" aria-label="Close navigation" onClick={() => setDrawer(false)}><Icon name="close" /></button>
            </div>
            <nav className="sbnav" aria-label="Main">
              {groups.map((g) => {
                const open = mini || !folded.includes(g.id)
                return (
                  <div key={g.id} className="nav-section">
                    {mini ? <div className="navlbl" aria-hidden="true" /> : (
                      <button type="button" className="navlbl navgrp" aria-expanded={open} onClick={() => toggleGroup(g.id)}>
                        <span className="lbl">{g.label}</span><span className={`navchev${open ? ' open' : ''}`} aria-hidden="true"><Icon name="chevron-down" small /></span>
                      </button>
                    )}
                    {open && g.items.map(([to, label, icon, count]) => (
                      <NavLink key={to} to={to} end={to === '/'} aria-label={mini ? label : undefined} title={mini ? label : undefined}
                        className={({ isActive }) => `nv${isActive ? ' on' : ''}`}>
                        <Icon name={icon} />
                        {!mini && <span className="lbl">{label}</span>}
                        {count ? <span className="cnt">{count}</span> : null}
                      </NavLink>
                    ))}
                  </div>
                )
              })}
            </nav>
            <div className="sbfoot">
              {!mini && <div className="sbnote">Auronova Consulting prototype · synthetic data only</div>}
              <div className="powered"><span className="pwlogo"><Logo dark /></span>{!mini && <span className="lbl">Powered by <b>AUREON<sup className="reg">®</sup></b></span>}</div>
            </div>
          </aside>
          {drawer && <button type="button" className="scrim" aria-label="Close navigation" onClick={() => setDrawer(false)} />}
          <div className="maincol">
            <header className="hdr">
              <button type="button" className="iconbtn hamb" aria-label="Open navigation" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
              <button type="button" className="iconbtn sbtoggle" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}><Icon name="menu" /></button>
              <div className="brandmark"><img className="bm-logo" src="/auronova-logo.png" alt="Auronova Consulting" /></div>
              <GlobalSearch />
              <UserMenu me={me.data} adminId={adminId} users={users.data ?? []} onSwitch={switchUser} />
            </header>
            <main className="content">
              <div className={`scr${dashboard ? ' exdash' : ''}`}>
                {me.data ? children : me.error ? <p className="callout red">Cannot reach the API. Start the server (npm run dev) and seed it (npm run seed).</p> : null}
              </div>
            </main>
          </div>
        </div>
      </div>
    </MeCtx.Provider>
  )
}

/** Shows the page only when the section is part of the user's role; otherwise a short note (the server refuses the data too). */
export function Gate({ section, children }: { section: Section; children: ReactNode }) {
  const me = useMe()
  if (canOpen(me, section)) return <>{children}</>
  return (
    <div className="empty">
      <Icon name="lock" />
      <b>{SECTION_LABEL[section]} is not part of your role</b>
      <span>Your menu on the left shows the sections you work in.</span>
      <NavLink to="/" className="btn btn-sm">Go to Home</NavLink>
    </div>
  )
}

/** User menu: who is signed in, and Sign out. The System Administrator also gets "View as" for every user, and a way back. */
function UserMenu({ me, adminId, users, onSwitch }: { me?: User; adminId?: string; users: User[]; onSwitch: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => { if (!btn.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  const roles = (u?: User) => u?.roles.map((r) => ROLES[r]).join(' · ') ?? ''
  const viewing = !!adminId && !!me && me.id !== adminId
  const admin = users.find((u) => u.id === adminId)
  const pick = (id: string) => { setOpen(false); onSwitch(id) }
  return (
    <>
      <button type="button" ref={btn} className="usr" aria-expanded={open} aria-haspopup="menu" aria-label={`Signed in as ${me?.name ?? ''}. Open the user menu`} onClick={() => setOpen((o) => !o)}>
        <span className="av">{me?.name?.[0] ?? '…'}</span>
        <span className="usrtxt"><span className="nm" style={{ display: 'block' }}>{me?.name ?? '…'}{viewing ? ' (view as)' : ''}</span><span className="rl" style={{ display: 'block' }}>{roles(me)}{me ? ` · ${me.entities.join('/')}` : ''}</span></span>
        <Icon name="chevron-down" small />
      </button>
      {open && (
        <div className="menu usrmenu" ref={panel} role="menu" aria-label="User menu">
          {viewing && (
            <button type="button" role="menuitem" onClick={() => pick(adminId!)}>
              <span className="av">{admin?.name[0] ?? 'S'}</span>
              <span><b>Back to {admin?.name ?? 'System Administrator'}</b><small>You are viewing as {me?.name}</small></span>
            </button>
          )}
          {adminId && <>
            <div className="tb-ph">View as (System Administrator)</div>
            {users.filter((u) => u.id !== adminId).map((u) => (
              <button key={u.id} type="button" role="menuitemradio" aria-checked={u.id === getUserId()} className={u.id === getUserId() ? 'on' : undefined} onClick={() => pick(u.id)}>
                <span className="av">{u.name[0]}</span>
                <span><b>{u.name}</b><small>{roles(u)}</small></span>
                {u.id === getUserId() && <Icon name="check" small />}
              </button>
            ))}
          </>}
          <button type="button" role="menuitem" className="usr-out" onClick={() => { setOpen(false); signOut() }}>
            <span className="row" style={{ gap: 10 }}><Icon name="sign-out" small />Sign out</span>
          </button>
        </div>
      )}
    </>
  )
}

type Suggestion = { kind: 'Case' | 'Alert'; id: string; label: string; sub: string }
/** FR-LP-011 global search: top matches appear while typing; Enter opens the full results page. */
function GlobalSearch() {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [items, setItems] = useState<Suggestion[]>([])
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(-1)
  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) { setItems([]); return }
    let alive = true
    const t = setTimeout(() => { api<Suggestion[]>(`/search/suggest?q=${encodeURIComponent(term)}`).then((r) => { if (alive) { setItems(r); setHi(-1) } }).catch(() => {}) }, 250)
    return () => { alive = false; clearTimeout(t) }
  }, [q])
  const go = (s: Suggestion) => { setOpen(false); setQ(''); nav(s.kind === 'Case' ? `/cases/${s.id}` : `/alerts/${s.id}`) }
  const all = () => { if (q.trim()) { setOpen(false); nav(`/search?q=${encodeURIComponent(q.trim())}`) } }
  return (
    <form className="search-global fld sbx" role="search" onSubmit={(e) => { e.preventDefault(); if (open && hi >= 0 && items[hi]) go(items[hi]); else all() }}>
      <span className="sic"><Icon name="search" small /></span>
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(items.length - 1, h + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(-1, h - 1)) } else if (e.key === 'Escape') setOpen(false) }}
        placeholder="Search CIF, name, alert, case, national ID, passport, SR…" aria-label="Global search" aria-autocomplete="list" aria-expanded={open && items.length > 0} />
      {open && q.trim().length >= 2 && items.length > 0 && (
        <div className="suggest" role="listbox" aria-label="Search suggestions">
          {items.map((s, i) => (
            <a key={s.kind + s.id} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''} href={s.kind === 'Case' ? `/cases/${s.id}` : `/alerts/${s.id}`} onMouseDown={(e) => { e.preventDefault(); go(s) }}>
              <span className="sg-kind">{s.kind}</span><span>{s.label}</span><span className="sg-sub">{s.sub}</span>
            </a>
          ))}
          <div className="suggest-all" onMouseDown={(e) => { e.preventDefault(); all() }}>Press Enter to see all results for "{q.trim()}"</div>
        </div>
      )}
    </form>
  )
}
