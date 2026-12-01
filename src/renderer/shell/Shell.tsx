import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { MenuId } from '@shared/types'
import { Icon, MENU_ICON } from '../components/Icon'
import { initials } from '../components/Parts'
import { Modal } from '../ui'
import { LOOK_LABEL, NEXT_LOOK, useAppearance } from '../appearance'
import { BAR_SLOT } from '../components/TopTabs'

export interface NavItem { id: MenuId; label: string; key?: string; group: number }
export interface Alert { tone: 'warn' | 'good' | 'bad' | 'acc'; label: string; text: string; action?: { label: string; go: () => void } }

/** A sliding indicator under the active element of a container (measured again on every look, glass, resize and font load). */
function useIndicator(container: RefObject<HTMLElement | null>, key: string, axis: 'y' | 'x') {
  const [box, setBox] = useState<{ a: number; b: number } | null>(null)
  const measure = useCallback(() => {
    const el = container.current?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!el) return setBox(null)
    setBox(axis === 'y' ? { a: el.offsetTop, b: el.offsetHeight } : { a: el.offsetLeft, b: el.offsetWidth })
  }, [container, axis])
  useLayoutEffect(() => { measure() }, [measure, key])
  useEffect(() => {
    window.addEventListener('resize', measure)
    void document.fonts?.ready.then(measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure])
  return box
}

export function Shell(props: {
  items: NavItem[]
  active: MenuId | null
  title: string
  onNav: (id: MenuId) => void
  onTour: () => void
  onSearch: (q: string) => void
  canSearch: boolean
  user: { name: string; roleName: string }
  shop: string
  counter: string
  clock: string
  alerts: Alert[]
  /** today's sales and bills for the top bar (owner and manager); null hides it */
  today?: { sales: string; bills: number } | null
  /** + New bill and Scan in the top bar (people who can bill) */
  onNewBill?: () => void
  logo: string
  onLock: () => void
  children: ReactNode
}) {
  const ap = useAppearance()
  const navs = useRef<HTMLElement>(null)
  const key = `${props.active}|${ap.look}|${ap.glass}`
  const nind = useIndicator(navs, key, 'y')
  const [menu, setMenu] = useState(false)
  const [alerts, setAlerts] = useState(false)
  const [q, setQ] = useState('')
  const prof = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  // Minimal Pills: the search box opens from the search icon
  const [searchOpen, setSearchOpen] = useState(false)

  useEffect(() => {
    if (!menu) return
    const f = (e: MouseEvent) => { if (!prof.current?.contains(e.target as Node)) setMenu(false) }
    window.addEventListener('mousedown', f)
    return () => window.removeEventListener('mousedown', f)
  }, [menu])

  return (
    <div className="shell">
      <aside className="side">
        <div className="logo"><i><img src={props.logo} alt="" /></i><span>Mars Cosmos</span></div>
        <nav className="navs" ref={navs} aria-label="Main menu">
          <div className="nind" style={nind ? { top: nind.a, height: nind.b, opacity: 1 } : { opacity: 0 }} />
          {props.items.map((m, i) => (
            <div key={m.id} style={{ display: 'contents' }}>
              {i > 0 && props.items[i - 1]!.group !== m.group && <div className="nav-sep" />}
              <button className="nav" data-tour={'menu-' + m.id} title={m.key ? `${m.label} (${m.key})` : m.label} aria-current={props.active === m.id ? 'page' : undefined} onClick={() => props.onNav(m.id)}>
                <Icon name={MENU_ICON[m.id]} /><span>{m.label}</span>{m.key && <kbd>{m.key}</kbd>}
              </button>
            </div>
          ))}
          <div className="nav-sep" />
          <button className="nav" data-tour="menu-tour" onClick={props.onTour} title="Take a tour: show the guided tour again"><Icon name="help" /><span>Take a tour</span></button>
        </nav>
        <div className="whocard">
          <b>{props.shop}</b>
          <div className="m">Counter {props.counter} · {props.user.name} ({props.user.roleName})</div>
          <div className="m num">{props.clock}</div>
        </div>
      </aside>

      <section className="mainp">
        <header className="bar">
          <h2>{props.title}</h2>
          {/* the open screen's own options (period, filter, settings tab) show here in Minimal Pills */}
          <div id={BAR_SLOT} className="barsub" />
          {props.today && <div className="today" title="Today's net sales and bills"><small>Today</small><b className="num">{props.today.sales}</b><span>{props.today.bills} bill{props.today.bills === 1 ? '' : 's'}</span></div>}
          <span className="sp" />
          {props.onNewBill && (
            <div className="qa">
              <button className="btn p sm" onClick={props.onNewBill}><Icon name="plus" />New bill</button>
              <button className="btn sm" title="Open Billing to scan a barcode" onClick={props.onNewBill}><Icon name="scan" />Scan</button>
            </div>
          )}
          {props.canSearch && (
            <label className={`search${searchOpen ? ' open' : ''}`}>
              <Icon name="srch" />
              <input ref={search} placeholder="Search items…" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)}
                onBlur={() => { if (!q.trim()) setSearchOpen(false) }}
                onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) { props.onSearch(q.trim()); setQ(''); setSearchOpen(false) } else if (e.key === 'Escape') { setQ(''); setSearchOpen(false) } }} />
            </label>
          )}
          <div className="ibtns">
            {props.canSearch && <button className="ib" title="Search items" aria-label="Search items" onClick={() => { setSearchOpen(true); requestAnimationFrame(() => search.current?.focus()) }}><Icon name="srch" /></button>}
            <button className="ib" title="Alerts" aria-label="Alerts" onClick={() => setAlerts(true)}><Icon name="bell" />{props.alerts.length > 0 && <span className="dot" />}</button>
          </div>
          <div className="prof" ref={prof} data-tour="lock" role="button" tabIndex={0} aria-haspopup="menu" aria-expanded={menu}
            onClick={() => setMenu((v) => !v)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMenu((v) => !v) } }}>
            <span className="av2">{initials(props.user.name)}</span>
            <div><b>{props.user.name}</b><small>{props.user.roleName} · Counter {props.counter}</small></div>
            <span className="muted"><Icon name="down" size={14} /></span>
            {menu && (
              <div className="pmenu" role="menu" onClick={(e) => e.stopPropagation()}>
                <button role="menuitem" onClick={(e) => { setMenu(false); ap.setLook(NEXT_LOOK[ap.look], e) }}>Switch look · {LOOK_LABEL[NEXT_LOOK[ap.look]]}</button>
                <button role="menuitem" onClick={(e) => { setMenu(false); ap.setGlass(!ap.glass, e) }}>Liquid Glass · {ap.glass ? 'turn off' : 'turn on'}</button>
                <button role="menuitem" onClick={() => { setMenu(false); props.onLock() }}>Lock screen</button>
              </div>
            )}
          </div>
        </header>
        <main className="view">{props.children}</main>
      </section>

      {alerts && (
        <Modal title="Alerts" onClose={() => setAlerts(false)}>
          {props.alerts.length ? props.alerts.map((a, i) => (
            <div className="srow" key={i}>
              <span className={`chip ${a.tone}`}>{a.label}</span>
              <div className="grow">{a.text}</div>
              {a.action && <button className="btn sm" onClick={() => { setAlerts(false); a.action!.go() }}>{a.action.label}</button>}
            </div>
          )) : <div className="empty">Nothing needs your attention.</div>}
        </Modal>
      )}
    </div>
  )
}
