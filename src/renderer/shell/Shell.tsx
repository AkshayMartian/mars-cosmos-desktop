import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { MenuId } from '@shared/types'
import { Icon, MENU_ICON } from '../components/Icon'
import { initials } from '../components/Parts'
import { Modal } from '../ui'
import { LOOK_LABEL, NEXT_LOOK, useAppearance } from '../appearance'

export interface NavItem { id: MenuId; label: string; key?: string; group: number }
export interface Alert { tone: 'warn' | 'good' | 'bad' | 'acc'; label: string; text: string; action?: { label: string; go: () => void } }

/** The screens shown as pill tabs in the top bar (Minimal Pills), when this person can open them. */
const TAB_IDS: MenuId[] = ['dashboard', 'billing', 'stock', 'customers', 'reports']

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
  logo: string
  onLock: () => void
  children: ReactNode
}) {
  const ap = useAppearance()
  const navs = useRef<HTMLElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const key = `${props.active}|${ap.look}|${ap.glass}`
  const nind = useIndicator(navs, key, 'y')
  const tind = useIndicator(tabs, key, 'x')
  const [menu, setMenu] = useState(false)
  const [alerts, setAlerts] = useState(false)
  const [q, setQ] = useState('')
  const prof = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!menu) return
    const f = (e: MouseEvent) => { if (!prof.current?.contains(e.target as Node)) setMenu(false) }
    window.addEventListener('mousedown', f)
    return () => window.removeEventListener('mousedown', f)
  }, [menu])

  const mainTabs = TAB_IDS.map((id) => props.items.find((m) => m.id === id)).filter((m): m is NavItem => !!m)
  // the screen that is open shows as one more tab when it is not one of the main five (Stock out, Products, Bills, ...)
  const extra = props.active && !TAB_IDS.includes(props.active) ? props.items.find((m) => m.id === props.active) : undefined
  const tabItems = extra ? [...mainTabs, extra] : mainTabs
  // every other menu of this person, under "More" at the end of the tabs
  const moreItems = props.items.filter((m) => !tabItems.includes(m))
  const [more, setMore] = useState(false)
  const moreRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!more) return
    const f = (e: MouseEvent) => { if (!moreRef.current?.contains(e.target as Node)) setMore(false) }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMore(false) }
    window.addEventListener('mousedown', f); window.addEventListener('keydown', k)
    return () => { window.removeEventListener('mousedown', f); window.removeEventListener('keydown', k) }
  }, [more])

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
          {tabItems.length > 0 && (
            <div className="ptabs" ref={tabs}>
              <div className="tind" style={tind ? { left: tind.a, width: tind.b, opacity: 1 } : { opacity: 0 }} />
              {tabItems.map((m) => <button key={m.id} aria-current={props.active === m.id ? 'page' : undefined} onClick={() => props.onNav(m.id)}>{m.label}</button>)}
            </div>
          )}
          {moreItems.length > 0 && (
            <div className="pmore" ref={moreRef}>
              <button type="button" className="pmore-b" aria-haspopup="menu" aria-expanded={more} onClick={() => setMore((v) => !v)}>More <Icon name="down" size={14} /></button>
              {more && (
                <div className="pmenu pmore-m" role="menu">
                  {moreItems.map((m) => (
                    <button key={m.id} role="menuitem" onClick={() => { setMore(false); props.onNav(m.id) }}>
                      <Icon name={MENU_ICON[m.id]} size={16} />{m.label}{m.key && <kbd>{m.key}</kbd>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <span className="sp" />
          {props.canSearch && (
            <label className="search">
              <Icon name="srch" />
              <input ref={search} placeholder="Search items…" aria-label="Search items" value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) { props.onSearch(q.trim()); setQ('') } }} />
            </label>
          )}
          <div className="ibtns">
            {props.canSearch && <button className="ib" title="Search items" aria-label="Search items" onClick={() => search.current?.focus()}><Icon name="srch" /></button>}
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
