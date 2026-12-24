import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { MenuId } from '@shared/types'
import { menuParent } from '@shared/types'
import { Icon, MENU_ICON } from '../components/Icon'
import { initials } from '../components/Parts'
import { Modal } from '../ui'
import { BAR_SLOT } from '../components/TopTabs'

export interface NavItem { id: MenuId; label: string; key?: string; group: number }
export interface Alert { tone: 'warn' | 'good' | 'bad' | 'acc'; label: string; text: string; action?: { label: string; go: () => void } }

export function Shell(props: {
  items: NavItem[]
  active: MenuId | null
  title: string
  onNav: (id: MenuId) => void
  /** the calculator button in the top bar (F8 does the same) */
  onCalc: () => void
  onSearch: (q: string) => void
  canSearch: boolean
  user: { name: string; roleName: string }
  shop: string
  clock: string
  /** today's sales and bills for the top bar (owner and manager); null hides it */
  today?: { sales: string; bills: number } | null
  /** + New bill in the top bar (people who can bill) */
  onNewBill?: () => void
  logo: string
  onLock: () => void
  /** owner only: forget this PC's activation and show the Activate screen */
  onDeactivate?: () => void
  children: ReactNode
}) {
  // No side-menu entry: Billing (+ New bill button or F1), Stock in and Stock out (buttons on Stock), Print stickers (button on Products),
  // Return / exchange (Bills), Suppliers (Stock), Day end (Dashboard), Settings (user menu).
  const ids = props.items.map((m) => m.id)
  const navItems = props.items.filter((m) => !menuParent(m.id, ids))
  // the screen they were opened from stays highlighted
  const current = (props.active && menuParent(props.active, ids)) || props.active
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(false)
  const [askOff, setAskOff] = useState(false)
  const [q, setQ] = useState('')
  const prof = useRef<HTMLDivElement>(null)

  // the menu drawer: Esc closes it; the guided tour opens it while it points at a menu item
  useEffect(() => {
    const f = (e: Event) => setDrawer((e as CustomEvent<boolean>).detail)
    window.addEventListener('mars:drawer', f)
    return () => window.removeEventListener('mars:drawer', f)
  }, [])
  useEffect(() => {
    if (!drawer) return
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false) }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [drawer])

  useEffect(() => {
    if (!menu) return
    const f = (e: MouseEvent) => { if (!prof.current?.contains(e.target as Node)) setMenu(false) }
    window.addEventListener('mousedown', f)
    return () => window.removeEventListener('mousedown', f)
  }, [menu])

  return (
    <div className="shell">
      <div className={'ov' + (drawer ? ' on' : '')} onClick={() => setDrawer(false)} />
      <aside className={'side' + (drawer ? ' on' : '')} aria-hidden={!drawer}>
        <div className="logo"><i><img src={props.logo} alt="" /></i><span>Mars Cosmos</span></div>
        <nav className="navs" aria-label="Main menu">
          {navItems.map((m, i) => (
            <div key={m.id} style={{ display: 'contents' }}>
              {i > 0 && navItems[i - 1]!.group !== m.group && <div className="nav-sep" />}
              <button className="nav" data-tour={m.id === 'billing' ? undefined : 'menu-' + m.id} tabIndex={drawer ? 0 : -1} title={m.key ? `${m.label} (${m.key})` : m.label} aria-current={current === m.id ? 'page' : undefined} onClick={() => { setDrawer(false); props.onNav(m.id) }}>
                <Icon name={MENU_ICON[m.id]} /><span>{m.label}</span>{m.key && <kbd>{m.key}</kbd>}
              </button>
            </div>
          ))}
        </nav>
        <div className="whocard">
          <b>{props.shop}</b>
          <div className="m">{props.user.name} ({props.user.roleName})</div>
          <div className="m num">{props.clock}</div>
        </div>
      </aside>


      <section className="mainp">
        <header className="bar">
          <button className="burger" aria-label="Open the menu" title="Menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
          <div className="brandtop"><i><img src={props.logo} alt="" /></i><div><b>Mars Cosmos</b><small>{props.shop}</small></div></div>
          <h2>{props.title}</h2>
          {/* the open screen's own options (period, filter, settings tab) show here in Minimal Pills */}
          <div id={BAR_SLOT} className="barsub" />
          {props.today && <div className="today" title="Today's net sales and bills"><small>Today</small><b className="num">{props.today.sales}</b><span>{props.today.bills} bill{props.today.bills === 1 ? '' : 's'}</span></div>}
          <span className="sp" />
          {props.onNewBill && (
            <div className="qa">
              <button className="btn p" data-tour="menu-billing" title="New bill (F1)" onClick={props.onNewBill}><Icon name="plus" />New bill</button>
            </div>
          )}
          {props.canSearch && (
            // always open; the magnifying glass (or Enter) shows the matching products in the Products list
            <form className="search topsearch" role="search" onSubmit={(e) => { e.preventDefault(); props.onSearch(q.trim()); setQ('') }}>
              <input placeholder="Search products…" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setQ('') }} />
              <button type="submit" title="Search products" aria-label="Show matching products"><Icon name="srch" /></button>
            </form>
          )}
          <div className="ibtns">
            {ids.includes('dayend') && <button className="ib" title="Day end" aria-label="Day end" onClick={() => props.onNav('dayend')}><Icon name="moon" /></button>}
            <button className="ib" data-tour="calc" title="Calculator (F8)" aria-label="Calculator" onClick={props.onCalc}><Icon name="calc" /></button>
          </div>
          <div className="prof" ref={prof} data-tour="lock" role="button" tabIndex={0} aria-haspopup="menu" aria-expanded={menu}
            onClick={() => setMenu((v) => !v)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMenu((v) => !v) } }}>
            <span className="av2">{initials(props.user.name)}</span>
            <div><b>{props.user.name}</b><small>{props.user.roleName}</small></div>
            <span className="muted"><Icon name="down" size={14} /></span>
            {menu && (
              <div className="pmenu" role="menu" onClick={(e) => e.stopPropagation()}>
                <button role="menuitem" onClick={() => { setMenu(false); props.onLock() }}>Lock screen</button>
                {ids.includes('settings') && <button role="menuitem" onClick={() => { setMenu(false); props.onNav('settings') }}>Settings</button>}
                {props.onDeactivate && <button role="menuitem" onClick={() => { setMenu(false); setAskOff(true) }}>Deactivate this PC</button>}
              </div>
            )}
          </div>
        </header>
        <main className="view">{props.children}</main>
      </section>

      {askOff && props.onDeactivate && (
        <Modal title="Deactivate this PC?" onClose={() => setAskOff(false)}>
          <p style={{ margin: 0 }}>Everyone is signed out and the Activate screen opens. You will need the activation key and the owner’s mobile number, and an internet connection, to activate again. Your shop data stays on this PC.</p>
          <div className="mfoot">
            <button className="btn" onClick={() => setAskOff(false)}>Cancel</button>
            <button className="btn danger" onClick={() => { setAskOff(false); props.onDeactivate?.() }}>Deactivate</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
