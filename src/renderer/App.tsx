import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { NotInPlan, useFeature } from './features'
import { formatRupees } from '@shared/money'
import type { LicenceInfo } from '@shared/licence'
import { homeFor, menuFor, type AppInfo, type MenuId, type StaffPublic } from '@shared/types'
import { Alterations } from './screens/Alterations'
import { Activate, Expired } from './screens/Licence'
import { Tour } from './Tour'
import { tourSteps } from '@shared/tour'
import { Bills } from './screens/Bills'
import { Billing } from './screens/Billing'
import { Customers } from './screens/Customers'
import { DayEnd } from './screens/DayEnd'
import { Login } from './screens/Login'
import { Placeholder } from './screens/Placeholder'
import { Reports } from './screens/Reports'
import { Returns } from './screens/Returns'
import { Setup } from './screens/Setup'
import { Products } from './screens/Products'
import { Settings } from './screens/Settings'
import { Stickers } from './screens/Stickers'
import { Stock } from './screens/Stock'
import defaultLogo from './assets/logo.svg' // shown until the downloaded logo is in the database
import { StockIn } from './screens/StockIn'
import { Suppliers } from './screens/Suppliers'
import { StockOut } from './screens/StockOut'
import { Dashboard } from './screens/Dashboard'
import { Shell, type Alert } from './shell/Shell'
import { ToastHost, toast } from './components/Toast'
import { setShades } from './colourDot'
import { Calculator } from './components/Calculator'

/** Screens are registered here as they are built. Anything missing falls back to Placeholder. */
interface ScreenProps {
  user: StaffPublic
  /** jump to another screen; `intent` tells it what to open, e.g. go('products', 'new') */
  go: (view: MenuId, intent?: string) => void
  intent?: string
  /** set when this screen was opened from another screen (not from the menu): returns there */
  back?: { label: string; go: () => void }
}

const canOpen = (u: StaffPublic, id: MenuId) => menuFor(u.role, u.menus).some((m) => m.id === id)

const SCREENS: Partial<Record<MenuId, (p: ScreenProps) => ReactElement>> = {
  dashboard: (p) => <Dashboard user={p.user} go={p.go} onReports={canOpen(p.user, 'reports') ? () => p.go('reports') : undefined} />,
  billing: (p) => <Billing user={p.user} intent={p.intent} />,
  bills: (p) => <Bills user={p.user} intent={p.intent} onReturns={canOpen(p.user, 'returns') ? () => p.go('returns') : undefined} />,
  alterations: (p) => <PlanGate feature="alterations"><Alterations user={p.user} /></PlanGate>,
  returns: (p) => <Returns onOpenBill={(id) => p.go('bills', 'bill:' + id)} />,
  products: (p) => <Products user={p.user} intent={p.intent} back={p.back} onStickers={(ids) => p.go('stickers', 'variants:' + ids.join(','))} onPrintStickers={menuFor(p.user.role, p.user.menus).some((m) => m.id === 'stickers') ? () => p.go('stickers') : undefined} />,
  reports: () => <Reports />,
  settings: () => <Settings />,
  stickers: (p) => <Stickers intent={p.intent} />,
  stockin: (p) => <StockIn canAddProduct={p.user.role === 'owner' || p.user.role === 'manager'} onNewProduct={() => p.go('products', 'new')} {...(p.back ? { back: p.back } : {})} onStickers={(id) => p.go('stickers', 'purchase:' + id)} />,
  suppliers: (p) => <Suppliers onStockIn={() => p.go('stockin')} />,
  customers: (p) => <Customers user={p.user} go={p.go} />,
  dayend: () => <DayEnd />,
  stockout: (p) => <StockOut user={p.user} />,
  stock: (p) => <Stock user={p.user}
    onStockIn={canOpen(p.user, 'stockin') ? () => p.go('stockin') : undefined}
    onStockOut={canOpen(p.user, 'stockout') ? () => p.go('stockout') : undefined}
    onSuppliers={canOpen(p.user, 'suppliers') ? () => p.go('suppliers') : undefined} />
}

/** The screen when the plan includes the feature, else the "not in your plan" card. */
function PlanGate({ feature, children }: { feature: string; children: ReactNode }) {
  return useFeature(feature) ? <>{children}</> : <NotInPlan feature={feature} />
}

const roleName: Record<StaffPublic['role'], string> = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier', store: 'Store staff' }
const clockText = (): string =>
  new Date().toLocaleString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [logo, setLogo] = useState<string | null>(null) // downloaded once, kept in the database
  useEffect(() => { void window.api.app.logo().then(setLogo) }, [])
  const [user, setUser] = useState<StaffPublic | null>(null)
  // Licence: nothing opens until this PC is activated, and an expired licence blocks the whole application (renewal screen only).
  const [lic, setLic] = useState<LicenceInfo | null>(null)
  useEffect(() => {
    const f = () => void window.api.licence.status().then(setLic)
    f()
    window.addEventListener('mars:licence-changed', f)
    return () => window.removeEventListener('mars:licence-changed', f)
  }, [])
  const needsActivation = !!lic && (lic.state === 'none' || lic.state === 'invalid') && !lic.skip
  const expired = !!lic && lic.state === 'expired' && !lic.skip
  // checked every minute: a licence that runs out while the app is open locks it at once
  useEffect(() => {
    const t = setInterval(() => void window.api.licence.status().then(setLic, () => undefined), 60_000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => { if (expired && user) { void window.api.auth.logout(); setUser(null) } }, [expired, user])
  const [view, setView] = useState<MenuId>('products')
  const [intent, setIntent] = useState<string | undefined>(undefined)
  // `from` = the screen that sent the user here (a button on another screen or a banner), so a Back button can return there.
  // Choosing from the menu, F1 or logging in clears it: those are fresh starts, not jumps.
  const [from, setFrom] = useState<MenuId | null>(null)
  const go = useCallback((v: MenuId, i?: string) => { setFrom(null); setIntent(i); setView(v) }, [])
  const jump = useCallback((v: MenuId, i?: string) => {
    // a button on one screen must not open a screen that is not in this person's menu
    if (user && !menuFor(user.role, user.menus).some((m) => m.id === v)) return toast('Your role cannot open that screen.')
    setFrom(v === view ? null : view); setIntent(i); setView(v)
  }, [view, user])
  const [searchNo, setSearchNo] = useState(0) // each top-bar search reloads the screen, even for the same words
  const [clock, setClock] = useState(clockText())
  // "Today" in the top bar (owner and manager): today's net sales and bills, read again on every screen change and after a sale
  const [today, setToday] = useState<{ sales: string; bills: number } | null>(null)
  const [todayTick, setTodayTick] = useState(0)
  useEffect(() => {
    if (!user || (user.role !== 'owner' && user.role !== 'manager') || !menuFor(user.role, user.menus).some((m) => m.id === 'dashboard' || m.id === 'reports')) return setToday(null)
    void window.api.reports.get('sales', 'today').then((r) => {
      const v = (l: string) => { const x = r.kpis.find((k) => k.label === l)?.value; return typeof x === 'number' ? x : 0 }
      setToday({ sales: formatRupees(v('Net sales')), bills: v('Bills') })
    }, () => setToday(null))
  }, [user, view, todayTick])
  useEffect(() => {
    const f = () => setTodayTick((t) => t + 1)
    window.addEventListener('mars:sale-saved', f)
    return () => window.removeEventListener('mars:sale-saved', f)
  }, [])
  const lastActive = useRef(Date.now())

  useEffect(() => {
    const f = () => void window.api.app.info().then(setInfo)
    f()
    window.addEventListener('mars:settings-saved', f) // the shop name in the top bar follows Settings
    return () => window.removeEventListener('mars:settings-saved', f)
  }, [])
  // a fresh look after every login: the backup warning and the setup flag change while the app stays open
  useEffect(() => { if (user) void window.api.app.info().then(setInfo) }, [user])
  // the shop's own colour shades, for the dots and drawings on every screen (the new number redraws them once read)
  const [, setShadesRead] = useState(0)
  useEffect(() => { if (user) void window.api.catalogue.colourShades().then((s) => { setShades(s); setShadesRead((n) => n + 1) }, () => undefined) }, [user])
  // The wizard stays until the owner finishes it: saving the shop name in step 1 already makes the shop count as set up.
  const [wizard, setWizard] = useState(false)
  // A PC activated in this session always starts with the setup wizard (Shop step first), even when the database already has data.
  const [onboarding, setOnboarding] = useState(false)
  // left = the owner clicked the menu during the wizard: no wizard again until the next login
  const [wizardLeft, setWizardLeft] = useState(false)
  useEffect(() => { if (user?.role === 'owner' && info && !wizardLeft && (!info.setupDone || onboarding)) setWizard(true); if (!user) { setWizard(false); setWizardLeft(false) } }, [user, info, onboarding, wizardLeft])
  // Guided tour: opens right after the setup wizard. Every activation shows it (even on a PC that has seen it before); otherwise only once per shop.
  // It has no menu button.
  // A menu click during the wizard leaves it for now (like Skip setup, but the shop is not marked as set up: the wizard comes back at the next owner login).
  const [tour, setTour] = useState(false)
  const leaveWizard = () => { setWizardLeft(true); setWizard(false); setOnboarding(false); if (onboarding || !info?.tourDone) setTour(true) }
  const [dismissed, setDismissed] = useState<string[]>([]) // banners the user removed; they come back after a restart
  const closeTour = () => { setTour(false); void window.api.app.tourDone().then(() => window.api.app.info().then(setInfo), () => undefined) }

  // F1 jumps to Billing from anywhere; F8 opens and closes the calculator
  const [calc, setCalc] = useState(false)
  useEffect(() => { if (!user) setCalc(false) }, [user])
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key === 'F8' && user) { e.preventDefault(); setCalc((v) => !v) }
      if (e.key === 'F1' && user && menuFor(user.role, user.menus).some((m) => m.id === 'billing')) { e.preventDefault(); go('billing') }
    }
    window.addEventListener('keydown', f)
    return () => window.removeEventListener('keydown', f)
  }, [user, go])

  const lock = useCallback(() => { void window.api.auth.logout(); setUser(null) }, [])
  // owner: forget this PC's activation; the Activate screen shows because the licence is gone
  const deactivate = useCallback(() => {
    void window.api.licence.deactivate().then(() => { setUser(null); window.dispatchEvent(new Event('mars:licence-changed')) }, (e: Error) => toast(e.message))
  }, [])

  // Clock + idle auto-lock (prototype: 10 minutes without a click or key).
  useEffect(() => {
    const touch = () => { lastActive.current = Date.now() }
    window.addEventListener('mousedown', touch)
    window.addEventListener('keydown', touch)
    const t = setInterval(() => {
      setClock(clockText())
      if (user && info && Date.now() - lastActive.current > info.idleMinutes * 60_000) lock()
    }, 20_000)
    return () => { window.removeEventListener('mousedown', touch); window.removeEventListener('keydown', touch); clearInterval(t) }
  }, [user, info, lock])

  const items = user ? menuFor(user.role, user.menus) : []
  const Screen = SCREENS[view]
  const fromLabel = from ? items.find((m) => m.id === from)?.label : undefined
  const back = from && fromLabel ? { label: fromLabel, go: () => go(from) } : undefined
  // Add product opened from Stock in shows its own "Back to Stock in" in the form, so no second button above it.
  const screenOwnsBack = (view === 'products' && intent === 'new') || view === 'stockin'

  // the banners above the screen (backup, licence)
  const alerts: Alert[] = []
  if (user && info?.backupWarn && (user.role === 'owner' || user.role === 'manager')) {
    alerts.push({ tone: 'warn', label: 'Backup', text: info.backupDays === null ? 'No backup has been taken yet.' : `The last backup is ${info.backupDays} days old.`, ...(user.role === 'owner' ? { action: { label: 'Back up now', go: () => jump('settings') } } : {}) })
  }
  if (user && lic && (lic.state === 'expiring' || lic.staleCheck)) {
    alerts.push({ tone: 'warn', label: 'Licence', text: lic.state === 'expiring' ? (lic.daysLeft === 0 ? 'The licence ends today.' : `The licence ends in ${lic.daysLeft} days.`) : `This PC has not reached the MARS server for ${lic.checkedDaysAgo} days.`, ...(user.role === 'owner' ? { action: { label: 'Renew', go: () => jump('settings') } } : {}) })
  }
  const canBill = items.some((m) => m.id === 'billing')

  return (
    <div className="app">
      {expired && lic ? (
        <Expired info={lic} onDone={setLic} />
      ) : needsActivation ? (
        <Activate info={lic} onDone={(l) => { setOnboarding(true); setLic(l) }} />
      ) : !user ? (
        <Login logo={logo ?? defaultLogo} onDone={(s) => { lastActive.current = Date.now(); setUser(s); go(homeFor(s.role, s.menus)) }} />
      ) : (
        <Shell
          items={items}
          // while the setup wizard is open, Settings is highlighted: the wizard fills in the Settings tabs
          active={wizard ? 'settings' : view}
          title={wizard ? 'Set up your shop' : items.find((m) => m.id === view)?.label ?? ''}
          onNav={(id) => { if (wizard) leaveWizard(); go(id) }}
          onCalc={() => setCalc((v) => !v)}
          canSearch={items.some((m) => m.id === 'products')}
          onSearch={(text) => { if (wizard) leaveWizard(); setSearchNo((n) => n + 1); go('products', 'q:' + text) }}
          user={{ name: user.name, roleName: user.roleName ?? roleName[user.role] }}
          shop={info?.shopName ?? ''}
          clock={clock}
          today={wizard ? null : today}
          onNewBill={canBill && !wizard ? () => go('billing') : undefined}
          logo={logo ?? defaultLogo}
          onLock={lock}
          {...(user.role === 'owner' ? { onDeactivate: deactivate } : {})}
        >
          <div className="work" key={wizard ? 'wizard' : view + (intent ?? '') + searchNo}>
            {alerts.filter((a) => !dismissed.includes(a.text)).map((a, i) => (
              <div className="notice" role="status" key={i}>
                <span>{a.text}</span>
                {a.action ? <button className="btn sm" onClick={a.action.go}>{a.action.label}</button> : <span>{a.label === 'Backup' ? 'Ask the owner to back up (Settings → Backup).' : 'Ask the owner to renew.'}</span>}
                <button className="btn sm" style={{ marginLeft: 'auto' }} aria-label={`Remove this message: ${a.text}`} onClick={() => setDismissed((d) => [...d, a.text])}>Remove</button>
              </div>
            ))}
            {/* key = remount on switch so each screen reloads fresh data */}
            {wizard
              ? <Setup onDone={() => { setWizard(false); setOnboarding(false); void window.api.app.info().then((i) => { setInfo(i); if (onboarding || !i.tourDone) setTour(true) }); go(homeFor(user.role, user.menus)) }} />
              : Screen ? <>
                  {back && !screenOwnsBack && <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn sm" data-back onClick={back.go}>&larr; Back to {back.label}</button></div>}
                  <Screen key={view} user={user} go={jump} intent={intent} back={back} />
                </> : <Placeholder title={items.find((m) => m.id === view)?.label ?? ''} />}
          </div>
        </Shell>
      )}
      {calc && user && <Calculator onClose={() => setCalc(false)} />}
      {tour && user && !wizard && <Tour steps={tourSteps(user.role, items.map((m) => m.id))} onClose={closeTour} />}
      <ToastHost />
    </div>
  )
}
