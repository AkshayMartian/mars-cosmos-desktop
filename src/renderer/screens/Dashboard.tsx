import { Fragment, useEffect, useMemo, useState } from 'react'
import { Icon } from '../components/Icon'
import { useFeature } from '../features'
import { formatRupees } from '@shared/money'
import type { ReportDto, ReportPeriod } from '@shared/reports'
import type { BillListRow } from '@shared/bills'
import type { ProductListRow, StockRow } from '@shared/catalogue'
import type { MenuId, StaffPublic } from '@shared/types'
import { Kpi, Progress, Skeleton, Thumb } from '../components/Parts'
import { TopTabs } from '../components/TopTabs'
import { Donut, TrendChart, shares, type Point } from '../charts/Charts'
import { fmtDate } from '../ui'
import { ALT_BOARD, type AltStage } from '@shared/alterations'

/*
 * Dashboard (owner and manager), laid out as in the MARS POS design: today's figures on top, then sales, best sellers,
 * sales by category with low stock, and the recent bills. Everything comes from data the app already has (the Sales and
 * Best sellers reports, products, stock levels and bills); nothing is estimated, and a part with no data says so.
 */
const RANGES = [['today', 'Today'], ['7', '7 days'], ['30', '30 days']] as const
type Range = (typeof RANGES)[number][0]

const greeting = (): string => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
const modeName = (m: string): string => (m === 'upi' ? 'UPI' : m.charAt(0).toUpperCase() + m.slice(1).replace('_', ' '))
const kpi = (r: ReportDto | null, label: string): number => { const v = r?.kpis.find((k) => k.label === label)?.value; return typeof v === 'number' ? v : 0 }
const rows = (r: ReportDto | null, id: string) => r?.tables.find((t) => t.id === id)?.rows ?? []
/** The same day text the Sales report uses, e.g. "01 Dec 2026". */
const dayKey = (d: Date): string => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
const daysAgo = (n: number): Date => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d }
/** Short money for small spaces: ₹950, ₹18.4k, ₹1.2L. */
const shortRupees = (paise: number): string => {
  const r = paise / 100
  if (Math.abs(r) >= 100000) return `₹${(r / 100000).toFixed(1).replace(/\.0$/, '')}L`
  if (Math.abs(r) >= 1000) return `₹${(r / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `₹${Math.round(r)}`
}
const isToday = (iso: string): boolean => dayKey(new Date(iso)) === dayKey(new Date())

export function Dashboard({ user, go, onReports }: { user: StaffPublic; go: (v: MenuId, intent?: string) => void; onReports?: () => void }) {
  const [range, setRange] = useState<Range>('7')
  const [sales, setSales] = useState<ReportDto | null>(null)
  const [best, setBest] = useState<ReportDto | null>(null)
  const [today, setToday] = useState<{ sales: ReportDto; best: ReportDto; week: ReportDto } | null>(null)
  const [products, setProducts] = useState<ProductListRow[]>([])
  const [photos, setPhotos] = useState<Record<string, string | null>>({})
  const [low, setLow] = useState<StockRow[] | null>(null)
  const [bills, setBills] = useState<BillListRow[] | null>(null)
  const [items, setItems] = useState<Record<string, number>>({})
  const [alts, setAlts] = useState<AltStage[] | null>(null)
  const hasAlterations = useFeature('alterations')
  const [failed, setFailed] = useState('')
  const fail = (e: unknown) => setFailed(e instanceof Error ? e.message : 'Could not load the figures.')

  useEffect(() => {
    let stale = false
    setSales(null); setBest(null)
    const p = range as ReportPeriod
    Promise.all([window.api.reports.get('sales', p, 30), window.api.reports.get('best', p, 30)])
      .then(([s, b]) => { if (!stale) { setSales(s); setBest(b) } })
      .catch((e: unknown) => { if (!stale) fail(e) })
    return () => { stale = true }
  }, [range])
  useEffect(() => {
    Promise.all([window.api.reports.get('sales', 'today', 30), window.api.reports.get('best', 'today', 30), window.api.reports.get('sales', '7', 30)])
      .then(([s, b, w]) => setToday({ sales: s, best: b, week: w }), fail)
    void window.api.catalogue.products().then(setProducts, () => undefined)
    void window.api.stock.levels('', true).then(setLow, () => setLow([]))
    void window.api.alterations.counts().then(setAlts, () => undefined)
    void window.api.bills.list('7', '', 'all').then((list) => {
      const recent = list.slice(0, 5)
      setBills(recent)
      // the number of pieces on each bill comes from the bill itself
      for (const b of recent) {
        void window.api.bills.detail(b.id).then((d) => setItems((m) => ({ ...m, [b.id]: d.bill.lines.reduce((a, l) => a + l.qty, 0) })), () => undefined)
      }
    }, () => setBills([]))
  }, [])

  // products by name (bill lines and stock labels carry the name); a name used twice is left out
  const byName = useMemo(() => {
    const m = new Map<string, ProductListRow | null>()
    for (const p of products) m.set(p.name, m.has(p.name) ? null : p)
    return m
  }, [products])
  const product = (name: string): ProductListRow | undefined => byName.get(name) ?? undefined

  // low stock, one entry per product and colour with its sizes
  const lowGroups = useMemo(() => {
    const m = new Map<string, { name: string; colour: string; sizes: { size: string; qty: number }[] }>()
    for (const r of low ?? []) {
      const parts = r.label.split(' · ')
      const name = parts[0] ?? r.label
      const size = parts.length > 1 ? parts[parts.length - 1]! : ''
      const colour = parts.length > 2 ? parts.slice(1, -1).join(' · ') : ''
      const key = name + '|' + colour
      const g = m.get(key) ?? { name, colour, sizes: [] }
      g.sizes.push({ size, qty: r.qty })
      m.set(key, g)
    }
    return [...m.values()].slice(0, 2)
  }, [low])

  const top = rows(best, 'products').slice(0, 4)

  // photos of the products shown (best sellers and low stock), read once each
  useEffect(() => {
    const want = [...top.map((p) => String(p['name'])), ...lowGroups.map((g) => g.name)]
      .map((n) => byName.get(n)?.id).filter((id): id is string => !!id && !(id in photos))
    for (const id of new Set(want)) {
      setPhotos((m) => ({ ...m, [id]: null }))
      void window.api.catalogue.photos(id).then((ph) => setPhotos((m) => ({ ...m, [id]: ph.find((x) => x.dataUrl)?.dataUrl ?? null })), () => undefined)
    }
  }, [top, lowGroups, byName, photos])
  const photoOf = (name: string): string | null => { const id = byName.get(name)?.id; return id ? photos[id] ?? null : null }

  if (failed) return <div className="banner bad">{failed}</div>
  if (!today) return <Skeleton />

  // today against yesterday, from the last 7 days of the Sales report
  const week = new Map(rows(today.week, 'days').map((d) => [String(d['day']), { bills: Number(d['bills'] ?? 0), sales: Number(d['sales'] ?? 0) }]))
  const yest = week.get(dayKey(daysAgo(1))) ?? { bills: 0, sales: 0 }
  const todaySales = kpi(today.sales, 'Net sales')
  const todayBills = kpi(today.sales, 'Bills')
  const salesNote = yest.sales > 0
    ? `${todaySales >= yest.sales ? '▲' : '▼'} ${Math.abs(((todaySales - yest.sales) / yest.sales) * 100).toFixed(1)}% vs yesterday`
    : 'No sales yesterday'
  const billDiff = todayBills - yest.bills
  const billNote = billDiff === 0 ? 'Same as yesterday' : `${billDiff > 0 ? '▲' : '▼'} ${Math.abs(billDiff)} ${billDiff > 0 ? 'more' : 'fewer'} than yesterday`
  const pieces = rows(today.best, 'products').reduce((a, p) => a + Number(p['pieces'] ?? 0), 0)

  // the chart: every day of the last 7 (days with no sales show as 0); 30 days shows the days that had sales
  let points: Point[] = []
  const days = rows(sales, 'days')
  if (range === 'today') points = [{ label: 'Today', value: kpi(sales, 'Net sales') }]
  else if (range === '7') {
    const m = new Map(days.map((d) => [String(d['day']), Number(d['sales'] ?? 0)]))
    points = [6, 5, 4, 3, 2, 1, 0].map((n) => { const d = daysAgo(n); return { label: d.toLocaleDateString('en-IN', { weekday: 'short' }), value: m.get(dayKey(d)) ?? 0 } })
  } else points = [...days].reverse().map((d) => ({ label: String(d['day'] ?? '').split(' ').slice(0, 2).join(' '), value: Number(d['sales'] ?? 0) }))
  const bestDay = days.reduce<{ day: string; v: number } | null>((m, d) => (Number(d['sales'] ?? 0) > (m?.v ?? -1) ? { day: String(d['day'] ?? ''), v: Number(d['sales'] ?? 0) } : m), null)
  const bestLabel = !bestDay ? '—' : range === 'today' ? `Today · ${shortRupees(bestDay.v)}`
    : range === '7' ? `${new Date(bestDay.day).toLocaleDateString('en-IN', { weekday: 'short' })} · ${shortRupees(bestDay.v)}`
    : `${bestDay.day.split(' ').slice(0, 2).join(' ')} · ${shortRupees(bestDay.v)}`

  const topPieces = Number(top[0]?.['pieces'] ?? 0) || 1
  const rangeLabel = RANGES.find(([k]) => k === range)![1].toLowerCase()

  // sales by category, returns already taken off; a category that only had returns has no slice
  const cat = new Map(rows(best, 'categories').map((c) => [String(c['name']), Number(c['sales'] ?? 0)] as [string, number]).filter(([, v]) => v > 0))
  const catList = [...cat.entries()].sort((a, b) => b[1] - a[1])
  const catParts = catList.length > 4 ? [...catList.slice(0, 3), ['Others', catList.slice(3).reduce((a, c) => a + c[1], 0)] as [string, number]] : catList
  const catPct = shares(catParts, (c) => c[1])
  const colours = (name: string): string => { const n = product(name)?.colours.length ?? 0; return n ? `${n} colour${n > 1 ? 's' : ''}` : '' }

  return (
    <>
      <div className="greet">
        <div><h1>{greeting()}, {user.name.split(/\s+/)[0]}</h1><p>Stay on top of today's sales, stock and customers.</p></div>
        {onReports && <button className="btn p" style={{ marginLeft: 'auto' }} onClick={onReports}><Icon name="chart" />Reports</button>}
      </div>

      <div className="kpis five">
        <Kpi label="Today's sales" value={todaySales} format={formatRupees} note={salesNote} />
        <Kpi label="Bills" value={todayBills} format={(n) => n.toLocaleString('en-IN')} note={billNote} tone={billDiff < 0 ? 'bad' : undefined} />
        <Kpi label="Pieces sold" value={pieces} format={(n) => n.toLocaleString('en-IN')} note={`Avg ${formatRupees(kpi(today.sales, 'Average bill'))} / bill`} />
        <Kpi label="Low or out of stock" value={low?.length ?? 0} format={String} note={low?.length ? '▼ Reorder soon' : 'All stocked'} tone={low?.length ? 'bad' : undefined} />
        {/* alteration jobs not yet handed over: the total, and beside it each column of the Alterations board */}
        {hasAlterations && <div className="kpi lift" aria-label="Alterations" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <small>Alterations</small>
            <div className="v">{alts?.reduce((a, s) => a + s.count, 0) ?? '—'}</div>
            <button type="button" className="btn sm" onClick={() => go('alterations')}>View all</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'auto auto', gap: '6px 14px', whiteSpace: 'nowrap' }}>
            {ALT_BOARD.map(([status, title]) => (
              <Fragment key={status}>
                <div className="sub">{title}</div>
                <strong className="num" style={{ textAlign: 'right' }}>{alts?.find((s) => s.status === status)?.count ?? '—'}</strong>
              </Fragment>
            ))}
          </div>
        </div>}
      </div>

      <div className="g3">
        <div className="card">
          <div className="hd">
            <h3>Sales</h3>
            <div className="legend"><span><i style={{ background: 'var(--bar1)' }} />Net sales</span></div>
            <TopTabs label="Period" value={range} options={RANGES} onChange={setRange} />
          </div>
          {sales ? <TrendChart points={points} /> : <div className="chart" />}
          <div className="mini">
            <div>Best period<b>{bestLabel}</b></div>
            <div>Total<b>{formatRupees(kpi(sales, 'Net sales'))}</b></div>
            <div>Avg bill<b>{formatRupees(kpi(sales, 'Average bill'))}</b></div>
          </div>
        </div>

        <div className="card">
          <div className="hd"><h3>Best sellers</h3></div>
          {!best ? <div className="empty">Loading…</div> : top.length ? top.map((p, i) => {
            const name = String(p['name'])
            return (
              <div className="li" key={name}>
                <Thumb src={photoOf(name)} kind={product(name)?.categoryIcon} colour={product(name)?.colours[0]} />
                <div className="t"><b>{name}</b><small>{colours(name) || formatRupees(Number(p['sales'] ?? 0))}</small><Progress pct={(Number(p['pieces'] ?? 0) / topPieces) * 100} i={i} /></div>
                <b className="n">{Number(p['pieces'] ?? 0)}</b>
              </div>
            )
          }) : <div className="empty">No sales in this period</div>}
        </div>

        <div className="card">
          <div className="hd"><h3>Sales by category</h3></div>
          {!best ? <div className="empty">Loading…</div> : catParts.length
            ? <Donut parts={catParts.map(([label], i) => ({ label, pct: catPct[i]! }))} centre={shortRupees(kpi(sales, 'Net sales'))} sub={rangeLabel} />
            : <div className="empty" style={{ padding: '14px 0' }}>No sales in this period</div>}
          <div className="hd" style={{ marginTop: 12 }}><h3>Low stock</h3><button className="btn sm" onClick={() => go('stock')}>View all</button></div>
          {lowGroups.length ? lowGroups.map((g) => (
            <div className="li" key={g.name + '|' + g.colour}>
              <Thumb src={photoOf(g.name)} kind={product(g.name)?.categoryIcon} colour={g.colour || product(g.name)?.colours[0]} />
              <div className="t"><b>{g.colour ? `${g.name} · ${g.colour}` : g.name}</b><div>{g.sizes.slice(0, 4).map((s, k) => <span key={k} className={`sz ${s.qty <= 0 ? 'out' : 'low'}`}>{s.size ? `${s.size} · ` : ''}{s.qty}</span>)}</div></div>
            </div>
          )) : <div className="empty" style={{ padding: '10px 0' }}>{low ? 'Nothing is low' : 'Loading…'}</div>}
        </div>
      </div>

      <div className="card">
        <div className="hd"><h3>Recent bills</h3><button className="btn sm" onClick={() => go('bills')}>All bills</button></div>
        {bills?.length ? (
          <div className="tw"><table>
            <thead><tr><th>Bill</th><th>Customer</th><th>Items</th><th>Amount</th><th>Mode</th><th>Time</th><th>Status</th></tr></thead>
            <tbody>{bills.map((b) => (
              <tr key={b.id} className="click" onClick={() => go('bills', 'bill:' + b.id)}>
                <td><b>{b.no}</b></td>
                <td>{b.customerName ?? 'Walk-in'}</td>
                <td className="num">{items[b.id] ?? ''}</td>
                <td className="num"><b>{formatRupees(b.grand)}</b></td>
                <td>{b.modes.map(modeName).join(' + ')}</td>
                <td className="muted">{isToday(b.at) ? new Date(b.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toUpperCase() : fmtDate(b.at)}</td>
                <td>{b.type === 'return' ? <span className="chip warn">Refunded</span> : b.status === 'cancelled' ? <span className="chip bad">Cancelled</span> : b.due > 0 ? <span className="chip bad">Unpaid</span> : <span className="chip good">Paid</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <div className="empty">{bills ? 'No bills in the last 7 days' : 'Loading…'}</div>}
      </div>
    </>
  )
}
