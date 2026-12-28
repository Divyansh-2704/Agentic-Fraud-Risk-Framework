/* Aureon UI for React. Needs React 18 or later and aureon-ui.css.
   Do not load aureon-ui.js next to this file: both would handle the same clicks.
   Anything not covered here can be written as plain JSX with the classes in components.md. */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';

const ICONS = {
  'dashboard': '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  'tasks': '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 12l3 3 5-6"/>',
  'list': '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  'people': '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14c2.8 0 5 2.2 5 5"/>',
  'table': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/>',
  'file-plus': '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M12 12v6M9 15h6"/>',
  'flask': '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3"/><path d="M7.5 15h9"/>',
  'upload': '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  'archive': '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>',
  'code': '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
  'sliders': '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  'shield-check': '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  'chart': '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  'trend': '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  'chip': '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  'eye': '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1"/><path d="M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  'file': '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h6"/>',
  'folder': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  'activity': '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  'check': '<path d="M5 12l5 5 9-10"/>',
  'alert': '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/>',
  'clock': '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  'shield': '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>',
  'flag': '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  'history': '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  'close': '<path d="M6 6l12 12M18 6L6 18"/>',
  'clipboard-check': '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 13l2 2 4-4"/>',
  'rocket': '<path d="M5 15c-1.5 1.3-2 4-2 6 2 0 4.7-.5 6-2"/><path d="M9 15l-3-3c1-4 4.5-8 12-9-.9 7.5-5 11-9 12z"/><circle cx="14.5" cy="9.5" r="1.6"/>',
  'inbox': '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z"/>',
  'cycle': '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3v5h5M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 21v-5h-5"/>',
  'server': '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01M11 7.5h6M11 16.5h6"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  'lock': '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  'plus': '<path d="M12 5v14M5 12h14"/>',
  'menu': '<path d="M4 6h16M4 12h16M4 18h16"/>',
  'calendar': '<path d="M5 6h14v14H5zM5 10h14M9 3v5M15 3v5"/>',
  'chevron-down': '<path d="M6 9l6 6 6-6"/>',
  'chevron-left': '<path d="M15 6l-6 6 6 6"/>',
  'chevron-right': '<path d="M9 6l6 6-6 6"/>',
  'bell': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  'sign-out': '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10"/>',
  'search': '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  'filter': '<path d="M4 5h16M7 12h10M10 19h4"/>',
  'columns': '<path d="M4 5h16v14H4zM10 5v14M16 5v14"/>',
  'download': '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  'tray': '<path d="M4 13l2.5-7h11L20 13v6H4zM4 13h5l1 2h4l1-2h5"/>',
  'sparkle': '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  'target': '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="3"/>',
  'laptop': '<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19h20"/>',
  'monitor': '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/>',
  'phone': '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  'user': '<circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/>',
  'mail': '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  'building': '<rect x="5" y="3" width="14" height="18" rx="1"/><path d="M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-5h4v5"/>',
  'wallet': '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>',
  'edit': '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
  'trash': '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
  'link': '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  'help': '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.5v.1"/>',
  'tool': '<path d="M14.5 6.5a4 4 0 0 1 5-1l-2.5 2.5 1 2 2 .5L21 8a4 4 0 0 1-5.5 5L8 20.500a2 2 0 0 1-3-3L12.500 10a4 4 0 0 1 2-3.500z"/>'
};
const LOGO = { light: '<circle cx="24" cy="24" r="19.5" fill="none" stroke="#2B6FE0" stroke-width="2.3" stroke-dasharray="112.5 10" stroke-dashoffset="-21" stroke-linecap="round"/><circle cx="7.2" cy="14.3" r="1.7" fill="#2B6FE0"/><circle cx="24" cy="24" r="12.6" fill="none" stroke="#2B6FE0" stroke-width="2" stroke-dasharray="17 4.5 23 4.5 25.6 4.5" stroke-dashoffset="6" stroke-linecap="round"/><circle cx="15.3" cy="32.8" r="1.6" fill="#2B6FE0"/><circle cx="24" cy="24" r="6.6" fill="none" stroke="#2B6FE0" stroke-width="1.8"/><path d="M24 20.6L24.9 23.1L27.4 24L24.9 24.9L24 27.4L23.1 24.9L20.6 24L23.1 23.1Z" fill="#2B6FE0"/><circle cx="29.2" cy="19.6" r="2.3" fill="#FFFFFF" stroke="#2B6FE0" stroke-width="1.4"/><path d="M38.6 33.2Q39.4 37.1 43.3 37.9Q39.4 38.7 38.6 42.6Q37.8 38.7 33.9 37.9Q37.8 37.1 38.6 33.2Z" fill="#2B6FE0"/>',
  dark: '<circle cx="24" cy="24" r="21.5" fill="#0E2A5C"/><circle cx="24" cy="24" r="19.5" fill="none" stroke="#3B8BF0" stroke-width="2.3" stroke-dasharray="112.5 10" stroke-dashoffset="-21" stroke-linecap="round"/><circle cx="7.2" cy="14.3" r="1.7" fill="#3B8BF0"/><circle cx="24" cy="24" r="12.6" fill="none" stroke="#3B8BF0" stroke-width="2" stroke-dasharray="17 4.5 23 4.5 25.6 4.5" stroke-dashoffset="6" stroke-linecap="round"/><circle cx="15.3" cy="32.8" r="1.6" fill="#3B8BF0"/><circle cx="24" cy="24" r="6.6" fill="#0A1A44" stroke="#3B8BF0" stroke-width="1.8"/><path d="M24 20.6L24.9 23.1L27.4 24L24.9 24.9L24 27.4L23.1 24.9L20.6 24L23.1 23.1Z" fill="#FFFFFF"/><circle cx="29.2" cy="19.6" r="2.3" fill="#FFFFFF" stroke="#3B8BF0" stroke-width="1.4"/><path d="M38.6 33.2Q39.4 37.1 43.3 37.9Q39.4 38.7 38.6 42.6Q37.8 38.7 33.9 37.9Q37.8 37.1 38.6 33.2Z" fill="#FFFFFF"/>' };
const cx = (...a) => a.filter(Boolean).join(' ');

export const iconNames = Object.keys(ICONS);

export function Icon({ name, small, className }) {
  if (!ICONS[name]) console.warn(`Aureon UI: no icon named "${name}"`);
  return <svg className={cx('i', small && 'sm', className)} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] || '' }} />;
}
export function Logo({ dark }) {
  return <svg className="alogo" viewBox="0 0 48 48" aria-hidden="true" dangerouslySetInnerHTML={{ __html: dark ? LOGO.dark : LOGO.light }} />;
}

/* ---------- Page frame ---------- */
function Popover({ button, panelClass, children, label }) {
  const [open, setOpen] = useState(false);
  const btn = useRef(null), panel = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = e => { if (!btn.current?.contains(e.target) && !panel.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return <>
    <button type="button" ref={btn} className={button.className} aria-expanded={open} aria-label={label} onClick={() => setOpen(o => !o)}>{button.content}</button>
    {open && <div className={panelClass} ref={panel}>{typeof children === 'function' ? children(() => setOpen(false)) : children}</div>}
  </>;
}

/* nav: [{ group?: 'Reports', items: [{ id, label, icon, hint, count }] }]
   notifications: [{ title, detail, when, tone: 'red' | 'amber' | 'green' }]
   nextEvent: { label, value, badge, content }   assistant: React node, or leave out */
export function Shell({ brand, name, subtitle, nav, current, onNavigate, user, onSignOut, notifications, nextEvent, assistant, dashboard, logo, children }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc);
  }, [open]);
  const go = id => { setOpen(false); onNavigate?.(id); };
  useEffect(() => { window.scrollTo(0, 0); }, [current]);
  const who = user && <><span className="av">{user.name[0]}</span><span className="usrtxt"><span className="nm" style={{ display: 'block' }}>{user.name}</span><span className="rl" style={{ display: 'block' }}>{user.role}</span></span></>;
  return <div className="app">
    <div className="shell">
      <aside className={cx('sb', open && 'open')} aria-label="Main navigation">
        <div className="sbhead"><span className="sblogo">{logo || <Logo dark />}</span><span className="sbname"><span className="sbt">{name}</span><span className="sbsub">{subtitle}</span></span>
          <button type="button" className="iconbtn sbx2" aria-label="Close navigation" onClick={() => setOpen(false)}><Icon name="close" /></button></div>
        <nav className="sbnav">{nav.map((g, i) => <React.Fragment key={g.group || i}>
          {g.group && <div className="navlbl"><span className="lbl">{g.group}</span></div>}
          {g.items.map(n => <button type="button" key={n.id} className={cx('nv', n.id === current && 'on')} aria-label={n.label} aria-current={n.id === current ? 'page' : undefined} onClick={() => go(n.id)}>
            <Icon name={n.icon} /><span className="lbl">{n.label}</span>
            {n.hint && <span className="nvtip" aria-hidden="true"><b>{n.label}</b><span>{n.hint}</span></span>}
            {n.count > 0 && <span className="cnt">{n.count}</span>}
          </button>)}
        </React.Fragment>)}</nav>
        <div className="sbfoot"><div className="powered"><span className="pwlogo"><Logo dark /></span><span className="lbl">Powered by <b>AUREON<sup className="reg">®</sup></b></span></div></div>
      </aside>
      {open && <button type="button" className="scrim" aria-label="Close navigation" onClick={() => setOpen(false)} />}
      <div className="maincol">
        <header className="hdr">
          <button type="button" className="iconbtn hamb" aria-label="Open navigation" onClick={() => setOpen(true)}><Icon name="menu" /></button>
          <div className="brandmark">{logo || <Logo />}<span className="bm-t">{brand}</span></div>
          <div className="tb-r">
            {nextEvent && <Popover panelClass="tb-pop mr-pop" button={{ className: 'mrmc', content: <><Icon name="calendar" small /><span className="mr-l">{nextEvent.label}</span><b>{nextEvent.value}</b>{nextEvent.badge && <span className="mr-n">{nextEvent.badge}</span>}<Icon name="chevron-down" small /></> }}>{nextEvent.content}</Popover>}
            {notifications && <Popover label={`${notifications.length} notifications`} panelClass="tb-pop nt-pop" button={{ className: 'iconbtn bell', content: <><Icon name="bell" small />{notifications.length > 0 && <span className="bell-n">{notifications.length}</span>}</> }}>
              {close => <><div className="tb-ph">Notifications</div>{notifications.length ? notifications.map((n, i) => <button type="button" className={cx('nt', n.tone)} key={i} onClick={() => { close(); n.onClick?.(); }}><i /><span><b>{n.title}</b><small>{n.detail}</small></span><em>{n.when}</em></button>) : <div className="nt-none">Nothing new.</div>}</>}
            </Popover>}
          </div>
          {user && !onSignOut && <div className="usr" style={{ cursor: 'default' }}>{who}</div>}
          {user && onSignOut && <Popover panelClass="menu" button={{ className: 'usr', content: <>{who}<Icon name="chevron-down" small /></> }}>
            <button type="button" onClick={onSignOut}><span className="row" style={{ gap: 10 }}><Icon name="sign-out" small />Sign out</span></button>
          </Popover>}
        </header>
        <main className="content"><div className={cx('scr', dashboard && 'exdash')}>{children}</div></main>
      </div>
    </div>
    {assistant}
  </div>;
}

/* Optional purple assistant tab. Pass as <Shell assistant={<Assistant ... />}> */
export function Assistant({ label = 'ASSISTANT', title = 'Assistant', suggestions = [], onAsk, children }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), id = useId();
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc);
  }, []);
  const ask = t => { if (t.trim()) { onAsk?.(t.trim()); setQ(''); } };
  return <>
    {!open && <button type="button" className="aitab" aria-label={`Open ${title}`} onClick={() => setOpen(true)}><Icon name="sparkle" /><span>{label}</span></button>}
    {open && <div className="aipanel" role="dialog" aria-label={title}>
      <div className="hd"><div className="row" style={{ gap: 8, color: 'var(--au-violet-700)', fontWeight: 700 }}><Icon name="sparkle" />{title}</div><button type="button" className="iconbtn" aria-label="Close assistant" onClick={() => setOpen(false)}><Icon name="close" /></button></div>
      <div className="bd">{suggestions.length > 0 && <div className="muted">Suggested questions:</div>}
        {suggestions.map(s => <button type="button" className="sugg" key={s} onClick={() => ask(s)}>{s}</button>)}
        {children}
        <div className="fld" style={{ marginTop: 'auto' }}><label htmlFor={id}>Your question</label><textarea id={id} value={q} onChange={e => setQ(e.target.value)} placeholder="Type a question…" /></div>
        <button type="button" className="btn" onClick={() => ask(q)}>Ask</button></div>
    </div>}
  </>;
}

/* ---------- Basics ---------- */
export const PageHeader = ({ title, action, children }) => {
  const head = <div className="ph"><h1>{title}</h1>{children && <p>{children}</p>}</div>;
  return action ? <div className="row between">{head}<div className="row">{action}</div></div> : head;
};

/* crumbs: [{ label, onClick }]  meta: [{ label, value }] */
export const RecordHeader = ({ crumbs = [], title, meta = [], action }) => <div>
  <div className="crumbs">{crumbs.map((c, i) => <React.Fragment key={i}>{i > 0 && <span>›</span>}{c.onClick ? <button type="button" onClick={c.onClick}>{c.label}</button> : <span>{c.label}</span>}</React.Fragment>)}</div>
  <div className="mhead"><div style={{ minWidth: 0 }}><h1>{title}</h1><div className="meta">{meta.map((m, i) => <span key={i}>{m.label}: <b>{m.value}</b></span>)}</div></div>{action && <div className="row">{action}</div>}</div>
</div>;

/* kind: primary, ghost, neutral, dark, warn2, ghostred, danger, ok2, go (one per screen) */
export function Button({ kind = 'primary', small, className, children, ...rest }) {
  return <button type="button" className={cx('btn', small && 'sm', kind !== 'primary' && kind, className)} {...rest}>
    {kind === 'go' ? <><span>{children}</span><span className="arr"><Icon name="arrow-right" small /></span></> : children}</button>;
}
/* tone: ok, warn, bad, blue, violet, or none for grey */
export const Pill = ({ tone, children }) => <span className={cx('pill', tone)}>{children}</span>;
export const Rag = ({ value }) => <span className={cx('rag', value)}><i />{value || 'n/a'}</span>;
/* tone: own (blue), dev (violet), usr (teal), mrg (pink), imv (green), com (amber), imp (grey) */
export const RoleChip = ({ tone = 'imp', children }) => <span className={cx('rchip', `r-${tone}`)}><i />{children}</span>;
export const Callout = ({ tone = 'blue', children }) => <p className={cx('callout', tone)}>{children}</p>;
export const Empty = ({ icon = 'search', title, children, action }) => <div className="empty"><Icon name={icon} /><b>{title}</b>{children && <span>{children}</span>}{action}</div>;
export const Success = ({ title, children, action }) => <div className="card donecard"><div className="dck ok"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" /><path d="M15 27l7 7 15-16" /></svg></div><div className="dtt">{title}</div><p className="dmsg">{children}</p>{action && <div style={{ marginTop: 18 }}>{action}</div>}</div>;
export const Card = ({ title, note, flush, className, children }) => <section className={cx('card', className)} style={flush ? { padding: 0, overflow: 'hidden' } : undefined}>{title && <h2>{title}</h2>}{note && <p className="muted" style={{ margin: '2px 0 14px' }}>{note}</p>}{children}</section>;

/* ---------- Overview ---------- */
/* items: [{ label, value, icon, tone, hot, onClick }]  tone: blue, violet, green, amber, red, gray */
export const Tiles = ({ items }) => <div className="otiles">{items.map(t => { const T = t.onClick ? 'button' : 'div'; return <T key={t.label} type={t.onClick ? 'button' : undefined} onClick={t.onClick} className={cx('otile', t.hot && 'hot')}><span className={cx('tile', t.tone || 'gray')}><Icon name={t.icon} /></span><span><span className="l">{t.label}</span><span className="v">{t.value}</span></span></T>; })}</div>;
/* stages: [{ label, icon, count, note, mine, onClick }] */
export const StageFlow = ({ stages }) => <div className="chev" style={stages.length === 7 ? undefined : { gridTemplateColumns: `repeat(auto-fit,minmax(130px,1fr))` }}>{stages.map(s => <button type="button" key={s.label} className={cx('chv', s.mine && 'mine')} onClick={s.onClick}><span className="st"><Icon name={s.icon} />{s.label}</span><span className="n">{s.count}</span><span className="sub">{s.note}</span></button>)}</div>;

/* tabs: [{ id, label, count, content }]  look: 'tab' for records, 'wbtab' for the overview work list */
export function Tabs({ tabs, look = 'tab', initial }) {
  const [on, setOn] = useState(initial || tabs[0].id), base = useId(), list = useRef(null);
  const key = e => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; const i = tabs.findIndex(t => t.id === on), n = (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length; setOn(tabs[n].id); list.current.children[n].focus(); };
  return <>
    <div className={look === 'tab' ? 'tabs' : 'wbtabs'} style={look === 'tab' ? { padding: '0 12px' } : undefined} role="tablist" ref={list} onKeyDown={key}>{tabs.map(t => <button type="button" key={t.id} role="tab" id={`${base}${t.id}`} aria-controls={`${base}${t.id}p`} aria-selected={t.id === on} tabIndex={t.id === on ? 0 : -1} className={cx(look, t.id === on && 'on')} onClick={() => setOn(t.id)}>{look === 'tab' ? t.label : <span>{t.label}</span>}{t.count != null && <span className={look === 'tab' ? 'tc' : cx('wbc', t.id === on && 'hot')}>{t.count}</span>}</button>)}</div>
    {tabs.filter(t => t.id === on).map(t => <div key={t.id} role="tabpanel" id={`${base}${t.id}p`} aria-labelledby={`${base}${t.id}`}>{t.content}</div>)}
  </>;
}
/* rows: [{ mark, title, id, detail, side, action }] */
export const WorkList = ({ rows }) => <ul className="wbl">{rows.map((r, i) => <li className="wbr" key={r.id || i}><span className="wbi" aria-hidden="true">{r.mark}</span><div className="wbm"><div className="wbt"><b>{r.title}</b>{r.id && <span className="mono muted">{r.id}</span>}</div><div className="wbs">{r.detail}</div></div><div className="wbx">{r.side}{r.action}</div></li>)}</ul>;

/* ---------- Table with search, filters, paging and empty state ---------- */
/* columns: [{ key, label, render?: row => node, text?: row => string (searched), value?: row => string (filtered), filter?: 'All priorities', nowrap }]
   The first column stays in view when the table scrolls sideways. */
export function DataTable({ columns, rows, rowKey = 'id', noun = 'items', searchLabel, pageSizes = [10, 20, 50], initialFilters = {}, toolbar }) {
  const [q, setQ] = useState(''), [f, setF] = useState(initialFilters), [showF, setShowF] = useState(false), [size, setSize] = useState(pageSizes[0]), [page, setPage] = useState(0), id = useId();
  const txt = (c, r) => String(c.text ? c.text(r) : r[c.key] ?? '');
  const val = (c, r) => String(c.value ? c.value(r) : r[c.key] ?? '');
  const filters = columns.filter(c => c.filter);
  const options = useMemo(() => Object.fromEntries(filters.map(c => [c.key, [...new Set(rows.map(r => val(c, r)))].filter(Boolean)])), [rows, columns]);
  const hit = rows.filter(r => (!q.trim() || columns.some(c => txt(c, r).toLowerCase().includes(q.trim().toLowerCase()))) && filters.every(c => !f[c.key] || val(c, r) === f[c.key]));
  const last = Math.max(0, Math.ceil(hit.length / size) - 1), p = Math.min(page, last), used = Object.values(f).filter(Boolean).length;
  const clear = () => { setQ(''); setF({}); setPage(0); };
  return <section className="card invcard">
    <div className="fx"><div className="fx-row">
      <div className="fld sbx"><label className="sr" htmlFor={id}>{searchLabel || `Search ${noun}`}</label><span className="sic"><Icon name="search" small /></span><input id={id} value={q} onChange={e => { setQ(e.target.value); setPage(0); }} placeholder={searchLabel || `Search ${noun}…`} /></div>
      {filters.length > 0 && <button type="button" className={cx('fx-btn', showF && 'on')} aria-expanded={showF} onClick={() => setShowF(!showF)}><Icon name="filter" small /> Filters{used > 0 && <span className="fx-n">{used}</span>}</button>}
      {toolbar}<span className="fx-count">{hit.length} {hit.length === 1 ? noun.replace(/ies$/, 'y').replace(/s$/, '') : noun}</span></div>
      {showF && <div className="fx-panel">{filters.map(c => <div className="fld" key={c.key}><label htmlFor={id + c.key}>{c.label}</label><select id={id + c.key} value={f[c.key] || ''} onChange={e => { setF({ ...f, [c.key]: e.target.value }); setPage(0); }}><option value="">{c.filter}</option>{options[c.key].map(o => <option key={o}>{o}</option>)}</select></div>)}</div>}
    </div>
    {hit.length ? <>
      <div className="scrollx invx"><table className="tbl reg reg2"><thead><tr>{columns.map((c, i) => <th key={c.key} className={i ? undefined : 'stk'}>{c.label}</th>)}</tr></thead>
        <tbody>{hit.slice(p * size, (p + 1) * size).map(r => <tr key={r[rowKey]}>{columns.map((c, i) => <td key={c.key} className={cx(!i && 'stk', c.nowrap && 'nowrap')}>{c.render ? c.render(r) : r[c.key]}</td>)}</tr>)}</tbody></table></div>
      <div className="pager"><label className="pgsz">View <select aria-label="Rows per page" value={size} onChange={e => { setSize(+e.target.value); setPage(0); }}>{pageSizes.map(s => <option key={s}>{s}</option>)}</select> of {hit.length}</label>
        <span className="pgnav"><span className="pgr">{p * size + 1}–{Math.min((p + 1) * size, hit.length)}</span><button type="button" className="pgb" aria-label="Previous page" disabled={!p} onClick={() => setPage(p - 1)}><Icon name="chevron-left" small /></button><button type="button" className="pgb" aria-label="Next page" disabled={p >= last} onClick={() => setPage(p + 1)}><Icon name="chevron-right" small /></button></span></div>
    </> : <Empty title={`No ${noun} match`} action={<Button small kind="neutral" onClick={clear}>Clear all filters</Button>}>Change the search or remove a filter.</Empty>}
  </section>;
}
/* Name cell for the first column */
export const NameCell = ({ name, id, onClick }) => <>{onClick ? <button type="button" className="link nmlink" onClick={onClick}>{name}</button> : <b>{name}</b>}<div className="mono muted">{id}</div></>;
/* Small stage bar: current is the 0-based position */
export const StageDots = ({ total, current }) => <div className="mdots" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i < current ? 'done' : i === current ? 'cur' : undefined} />)}</div>;

/* ---------- Choices. All are controlled: value + onChange ---------- */
const opt = o => (typeof o === 'object' ? o : { value: o, label: o });
export const Segmented = ({ options, value, onChange, label, small }) => <div className={cx('seg', small && 'sm')} role="group" aria-label={label} style={{ justifySelf: 'start', alignSelf: 'flex-start' }}>{options.map(opt).map(o => <button type="button" key={o.value} className={o.value === value ? 'on' : undefined} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}{o.count != null && <span className="c">{o.count}</span>}</button>)}</div>;
export const Chips = ({ options, value, onChange, label }) => <div className="chips" role="radiogroup" aria-label={label}>{options.map(opt).map(o => <button type="button" role="radio" key={o.value} aria-checked={o.value === value} className={cx('chip', o.value === value && 'on')} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
export const MultiChips = ({ options, value = [], onChange, label }) => <div className="chips" role="group" aria-label={label}>{options.map(opt).map(o => { const on = value.includes(o.value); return <button type="button" role="checkbox" key={o.value} aria-checked={on} className={cx('chip multi', on && 'on')} onClick={() => onChange(on ? value.filter(v => v !== o.value) : [...value, o.value])}><span className="ck">✓</span>{o.label}</button>; })}</div>;
/* options: [{ value, label, note, tone: 'ok' | 'warn' | 'bad' }] */
export const OutcomeCards = ({ options, value, onChange }) => <div className="cards4">{options.map(o => <button type="button" key={o.value} className={cx('vcard', `vc-${o.tone}`, o.value === value && 'on')} aria-pressed={o.value === value} onClick={() => onChange(o.value)}><b>{o.label}</b><small>{o.note}</small></button>)}</div>;
export const OptionCards = ({ options, value, onChange }) => <div className="fwopts">{options.map(o => <button type="button" key={o.value} className={cx('fwo', o.value === value && 'on')} aria-pressed={o.value === value} onClick={() => onChange(o.value)}><span className="fwo-r" /><span><b>{o.label}</b><small>{o.note}</small></span></button>)}</div>;

/* ---------- Forms ---------- */
export const FormGrid = ({ children }) => <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,300px),1fr))' }}>{children}</div>;
export const FormSection = ({ children }) => <div className="sect">{children}</div>;
/* One <input>, <select> or <textarea> as the child gets its id. For Chips and other groups pass group. */
export function Field({ label, required, optional, hint, error, full, group, children }) {
  const id = useId(), mark = <>{required && <> <b>*</b></>}{optional && <> <span className="opt">(optional)</span></>}</>;
  return <div className={cx('fld', full && 'full')}>{group ? <span className="flbl">{label}{mark}</span> : <label htmlFor={id}>{label}{mark}</label>}
    {group ? children : React.cloneElement(children, { id, 'aria-invalid': error ? true : undefined })}{hint && <div className="hint">{hint}</div>}{error && <div className="errtxt" role="alert">{error}</div>}</div>;
}
export const ActionBar = ({ left, children }) => <div className="full abar"><span className="row" style={{ gap: 8 }}>{left}</span>{children}</div>;

/* ---------- Record page ---------- */
/* items: [{ label, value, note, tone: 'ok' | 'warn' | 'bad' }] */
export const FactStrip = ({ items }) => <div className="mfacts" style={{ margin: 0 }}>{items.map(m => <div className={cx('mf', m.tone)} key={m.label}><span className="mfl">{m.label}</span><b>{m.value}</b><small>{m.note}</small></div>)}</div>;
/* stages: [{ label, icon, note }]  current: 0-based position */
export const Tracker = ({ stages, current, stopped }) => <section className="card trk-card"><div className="tracker" style={{ gridTemplateColumns: `repeat(${stages.length},minmax(96px,1fr))`, overflowX: 'auto' }}>{stages.map((s, i) => <div key={s.label} className={cx('tk', i < current && 'done', i === current && (stopped ? 'bad' : 'cur'))}><span className="node"><Icon name={i < current ? 'check' : i === current && stopped ? 'close' : s.icon} /></span><span className="t">{s.label}</span><span className="dd">{s.note}</span></div>)}</div></section>;
/* steps: [{ title, who, state: 'done' | 'cur' | 'todo' }] */
export const WorkPanel = ({ heading, steps, title, note, status, children }) => <div className="work"><div className="wf"><h3>{heading}</h3><ol>{steps.map((s, i) => <li key={s.title} className={s.state}><div className="wfb"><span className="n">{s.state === 'done' ? <Icon name="check" small /> : i + 1}</span><span><span className="tt">{s.title}</span><span className="ws">{s.who}</span></span></div></li>)}</ol></div>
  <div className="act"><div className="ahead"><div><h2>{title}</h2><p>{note}</p></div>{status}</div>{children}</div></div>;
export const RecordSection = ({ title, children }) => <div className="rsect"><h4>{title}</h4>{children}</div>;
/* items: [{ label, value, wide }] */
export const Facts = ({ items }) => <dl className="kv2">{items.map(x => <div key={x.label} className={x.wide ? 'wide' : undefined}><dt>{x.label}</dt><dd className={x.value ? undefined : 'none'}>{x.value || 'Not recorded'}</dd></div>)}</dl>;
export const DocumentRow = ({ name, detail, onDownload }) => <div className="doc"><Icon name="file" small /><span>{name}</span><span className="muted">{detail}</span><button type="button" className="dlb" onClick={onDownload}><Icon name="download" small /><span>Download</span></button></div>;
export const Decision = ({ left, children, action }) => <div className="decide">{children}<div className="abar"><span className="row" style={{ gap: 8 }}>{left}</span>{action}</div></div>;
/* groups: [{ title, status, state, events: [{ label, tone, details: { By: 'Sam Lee' } }] }] */
export const History = ({ groups }) => <div className="aud">{groups.map((g, i) => <div key={g.title} className={cx('ag', g.state)}><div className="agh"><span className="agn">{i + 1}</span><span className="agt">{g.title}</span><span className="ags">{g.status}</span></div><div className="ats">{(g.events || []).map((e, j) => <div key={j} className={cx('at', e.tone)} tabIndex={0}><span className="atd" /><span className="atl">{e.label}</span><div className="tip" role="tooltip">{Object.entries(e.details || {}).map(([k, v]) => <div className="tr" key={k}><span>{k}</span><b>{v}</b></div>)}</div></div>)}</div></div>)}</div>;

/* ---------- Dashboard: use inside <Shell dashboard> ---------- */
export const Ring = ({ value, label, tone }) => <div className={cx('ring', tone)}><svg viewBox="0 0 42 42" aria-hidden="true"><circle className="trk" cx="21" cy="21" r="15.9155" /><circle className="val" cx="21" cy="21" r="15.9155" style={{ strokeDasharray: `${value} ${100 - value}`, strokeDashoffset: 25 }} /></svg><div className="rc"><b>{value}%</b><span>{label}</span></div></div>;
/* tone: ok, warn, bad. issues: [{ text, tone, onClick }]. mix: [{ label, value, tone: 'low' | 'med' | 'high' | 'none' }] */
export const SummaryBand = ({ heading, verdict, tone, detail, scope, score, scoreLabel, scoreTitle, scoreNote, issues, issuesTitle = 'Key issues', mix, mixTitle, mixTotal }) => <section className="exb" style={{ margin: 0 }}>
  <div className="exb-hd"><div className="exb-hl"><div className="exl">{heading}</div><div className="exb-pr"><div className={cx('post', tone)}><i />{verdict}</div><span className="exb-d">{detail}</span></div></div>{scope && <div className="exb-meta"><span className="exl">Scope</span><b>{scope}</b></div>}</div>
  <div className="exb-bd"><div className="exb-comp"><Ring value={score} label={scoreLabel} tone={tone} /><div className="exb-ct"><div className="exl">{scoreTitle}</div><div className="exs">{scoreNote}</div></div></div>
    <div className="exb-post"><div className="exl">{issuesTitle}</div><ul className="msgs">{issues.map(m => <li key={m.text}><button type="button" className={cx('msg', m.tone)} onClick={m.onClick}><i /><span>{m.text}</span><em aria-hidden="true">→</em></button></li>)}</ul></div>
    <div className="exb-rag"><div className="exl">{mixTitle}</div><div className="exbig">{mixTotal}</div><div className="ragbar">{mix.filter(m => m.value).map(m => <span key={m.label} className={`rs s-${m.tone}`} style={{ flexGrow: m.value }}>{m.value}</span>)}</div><div className="raglg">{mix.map(m => <span key={m.label}><i className={`sw s-${m.tone}`} />{m.label} <b>{m.value}</b></span>)}</div></div></div></section>;
/* items: [{ label, value, note, icon, tone, onClick }] */
export const KpiTiles = ({ items }) => <div className="kpis dk">{items.map(k => <Row className={cx('kpi', k.onClick && 'kbtn')} key={k.label} onClick={k.onClick}><div className={cx('tile', k.tone || 'blue')}><Icon name={k.icon} /></div><div><div className="l">{k.label}</div><div className="v">{k.value}</div><div className="ks">{k.note}</div></div></Row>)}</div>;
export const SectionHeading = ({ children }) => <div className="dh" style={{ margin: '14px 0 0' }}>{children}</div>;
/* Two cards side by side. wide: 'left' or 'right' */
export const Pair = ({ wide = 'right', children }) => <div className={wide === 'left' ? 'exgrid' : 'exgrid2'} style={{ marginTop: 0 }}>{children}</div>;
export const ChartCard = ({ title, note, tools, children }) => <section className="ccard" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}><div className="cch"><div><h3>{title}</h3>{note && <p>{note}</p>}</div>{tools}</div>{children}</section>;
const COLOR = { high: 'var(--au-red-600)', med: 'var(--au-amber-500)', low: 'var(--au-green-600)', none: 'var(--au-slate-300)', 1: 'var(--au-primary-600)', '1l': 'var(--au-primary-300)', 2: 'var(--au-violet-600)' };
/* A button when it opens something, otherwise plain text. */
const Row = ({ onClick, ...rest }) => (onClick ? <button type="button" onClick={onClick} {...rest} /> : <div {...rest} />);
/* segments: [{ label, value, tone, note, onClick }]  tone: high, med, low, none, 1 (blue), 1l (light blue), 2 (violet) */
export function Donut({ segments, note, total }) {
  const sum = segments.reduce((a, s) => a + s.value, 0) || 1; let at = 0;
  return <div className="dnw"><div className="dn"><svg viewBox="0 0 42 42" aria-hidden="true"><circle className="trk" cx="21" cy="21" r="15.9155" />{segments.filter(s => s.value > 0).map(s => { const p = s.value / sum * 100, o = 25 - at; at += p; return <circle key={s.label} className="sg" cx="21" cy="21" r="15.9155" style={{ stroke: COLOR[s.tone], strokeDasharray: `${p} ${100 - p}`, strokeDashoffset: o }} />; })}</svg><div className="rc"><b>{total ?? sum}</b><span>{note}</span></div></div>
    <div className="dnl">{segments.map(s => <Row className="dli" key={s.label} onClick={s.onClick}><i style={{ background: COLOR[s.tone] }} /><span>{s.label}</span><b>{s.value}</b><small>{s.note}</small></Row>)}</div></div>;
}
/* series: [{ label, tone }]  data: [{ label, sub, state: 'past' | 'now', values: [..] }] */
export function Columns({ series, data, onSelect }) {
  const tot = data.map(d => d.values.reduce((a, b) => a + b, 0)), max = Math.max(1, ...tot);
  return <><div className="legend">{series.map(s => <span key={s.label}><i className={`sw s-${s.tone}`} />{s.label}</span>)}</div>
    <div className="vc">{data.map((d, i) => <div className={cx('vcc', d.state)} key={d.label}><div className="vcp"><span className={cx('hbv', !tot[i] && 'zero')} style={{ cursor: 'default', textDecoration: 'none' }}>{tot[i]}</span>{tot[i] > 0 && <div className="vcb" style={{ height: Math.max(4, Math.round(tot[i] / max * 150)) }}>{d.values.map((v, j) => v > 0 && <button type="button" key={j} className={`hbs s-${series[j].tone}`} style={{ flexGrow: v }} aria-label={`${d.label}, ${series[j].label}: ${v}`} onClick={() => onSelect?.(d, series[j])}><span className="ttip">{v} · {series[j].label}</span></button>)}</div>}</div><div className="vcl">{d.label}{d.sub && <small>{d.sub}</small>}</div></div>)}</div></>;
}
const HEAT = { high: '220,38,38', med: '217,119,6', low: '22,163,74', none: '100,116,139' };
/* columns: [{ label, tone }]  rows: [{ label, values: [..] }] */
export function Heatmap({ rowTitle, columns, rows, onSelect }) {
  const max = Math.max(1, ...rows.flatMap(r => r.values));
  return <div className="scrollx"><table className="hmap"><thead><tr><th>{rowTitle}</th>{columns.map(c => <th key={c.label}><i className={`sw s-${c.tone}`} /> {c.label}</th>)}<th>Total</th></tr></thead><tbody>{rows.map(r => <tr key={r.label}><th>{r.label}</th>{r.values.map((v, i) => { const a = v ? .15 + .6 * v / max : 0; return <td key={i}><button type="button" className={cx('hx', !v && 'z')} disabled={!v || !onSelect} style={v ? { background: `rgba(${HEAT[columns[i].tone]},${a.toFixed(2)})` } : undefined} aria-label={`${r.label}, ${columns[i].label}: ${v}`} onClick={() => onSelect(r, columns[i])}>{v}</button></td>; })}<td className="tot">{r.values.reduce((a, b) => a + b, 0)}</td></tr>)}</tbody></table></div>;
}
/* rows: [{ id, title, reason, more, tone: 'bad' | 'warn', side, sideNote, onClick }] */
export const RankedList = ({ rows }) => <ol className="wl2">{rows.map((r, i) => <li key={r.id ?? i}><button type="button" className={cx('wrow', r.tone === 'bad' && 'bad')} onClick={r.onClick}><span className="wrk">{i + 1}</span><span className="wmain"><span className="wname">{r.title}</span><span className="wwhy"><b className={r.tone}>{r.reason}</b>{r.more && <em>{r.more}</em>}</span></span><span className="wside">{r.side}<small>{r.sideNote}</small></span><i className="wgo" aria-hidden="true" /></button></li>)}</ol>;
/* rows: [{ label, value, part }]  part is the red share of value */
export function BarList({ rows }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return <div className="own">{rows.map(r => <Row className="ow" key={r.label} onClick={r.onClick}><span className="owl">{r.label}</span><span className="owt"><span className="owb" style={{ width: `${r.value / max * 100}%` }}>{r.part > 0 && <span className="owo" style={{ width: `${r.part / r.value * 100}%` }} />}</span></span><b>{r.value}</b></Row>)}</div>;
}
export function Expandable({ title, note, children }) {
  const [open, setOpen] = useState(false);
  return <div><button type="button" className={cx('exdt', open && 'open')} aria-expanded={open} onClick={() => setOpen(!open)}><span><b>{title}</b><small>{note}</small></span><em>{open ? 'Hide' : 'Show'}<i className="exchev" /></em></button>{open && <div style={{ marginTop: 14 }}>{children}</div>}</div>;
}
