import { useEffect, useState } from 'react'
import { formatRupees } from '@shared/money'
import type { ReportDto, ReportPeriod } from '@shared/reports'
import type { BillListRow } from '@shared/bills'
import type { StockRow } from '@shared/catalogue'
import type { MenuId, StaffPublic } from '@shared/types'
import { Kpi, Pills, Progress, Skeleton, Thumb } from '../components/Parts'
import { Donut, TrendChart, shares } from '../charts/Charts'
import { fmtDate } from '../ui'

/*
 * Dashboard (owner and manager): today's picture from data the app already has — the Sales and Best sellers reports,
 * stock levels and today's bills. Nothing here is estimated or made up; a part with no data says so.
 */
const RANGES = [['today', 'Today'], ['7', '7 days'], ['30', '30 days']] as const
type Range = (typeof RANGES)[number][0]

const greeting = (): string => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening' }
const modeName = (m: string): string => (m === 'upi' ? 'UPI' : m.charAt(0).toUpperCase() + m.slice(1).replace('_', ' '))
const kpi = (r: ReportDto | null, label: string): number => { const v = r?.kpis.find((k) => k.label === label)?.value; return typeof v === 'number' ? v : 0 }

export function Dashboard({ user, go }: { user: StaffPublic; go: (v: MenuId, intent?: string) => void }) {
  const [range, setRange] = useState<Range>('7')
  const [sales, setSales] = useState<ReportDto | null>(null)
  const [best, setBest] = useState<ReportDto | null>(null)
  const [low, setLow] = useState<StockRow[] | null>(null)
  const [bills, setBills] = useState<BillListRow[] | null>(null)
  const [failed, setFailed] = useState('')

  useEffect(() => {
    let stale = false
    setSales(null); setBest(null)
    const p = range as ReportPeriod
    Promise.all([window.api.reports.get('sales', p, 30), window.api.reports.get('best', p, 30)])
      .then(([s, b]) => { if (!stale) { setSales(s); setBest(b) } })
      .catch((e: unknown) => { if (!stale) setFailed(e instanceof Error ? e.message : 'Could not load the figures.') })
    return () => { stale = true }
  }, [range])
  useEffect(() => {
    void window.api.stock.levels('', true).then(setLow, () => setLow([]))
    void window.api.bills.list('today', '', 'all').then(setBills, () => setBills([]))
  }, [])

  if (failed) return <div className="banner bad">{failed}</div>
  if (!sales || !best) return <Skeleton />

  const days = sales.tables.find((t) => t.id === 'days')?.rows ?? []
  const points = [...days].reverse().map((d) => ({ label: String(d['day'] ?? '').split(' ').slice(0, 2).join(' '), value: Number(d['sales'] ?? 0) }))
  const bestDay = days.reduce<{ day: string; v: number } | null>((m, d) => (Number(d['sales'] ?? 0) > (m?.v ?? -1) ? { day: String(d['day'] ?? ''), v: Number(d['sales'] ?? 0) } : m), null)
  const products = (best.tables.find((t) => t.id === 'products')?.rows ?? []).slice(0, 4)
  const topPieces = Number(products[0]?.['pieces'] ?? 0) || 1
  const modes = sales.tables.find((t) => t.id === 'modes')?.rows ?? []
  const pct = shares(modes, (m) => Number(m['amount'] ?? 0))
  const mix = modes.map((m, i) => ({ label: modeName(String(m['mode'] ?? '')), pct: pct[i]! }))
  const lowList = (low ?? []).slice(0, 3)
  const rangeLabel = RANGES.find(([k]) => k === range)![1].toLowerCase()

  return (
    <>
      <div className="greet">
        <div><h1>{greeting()}, {user.name.split(/\s+/)[0]}</h1><p>Stay on top of sales, stock and bills.</p></div>
        <span style={{ flex: 1 }} />
        <Pills label="Period" value={range} options={RANGES} onChange={setRange} />
      </div>

      <div className="kpis">
        <Kpi label={`Net sales · ${rangeLabel}`} value={kpi(sales, 'Net sales')} format={formatRupees} note={kpi(sales, 'Returns') ? `Returns ${formatRupees(kpi(sales, 'Returns'))}` : 'No returns'} />
        <Kpi label="Bills" value={kpi(sales, 'Bills')} format={(n) => n.toLocaleString('en-IN')} />
        <Kpi label="Average bill" value={kpi(sales, 'Average bill')} format={formatRupees} />
        <Kpi label="Low-stock items" value={low?.length ?? 0} format={(n) => String(n)} note={low?.length ? 'Reorder soon' : 'All stocked'} tone={low?.length ? 'bad' : undefined} />
      </div>

      <div className="g3">
        <div className="card">
          <div className="hd"><h3>Sales</h3><div className="legend"><span><i style={{ background: 'var(--bar1)' }} />Net sales per day</span></div></div>
          <TrendChart points={points} />
          <div className="mini">
            <div>Best day<b>{bestDay ? `${bestDay.day.split(' ').slice(0, 2).join(' ')} · ${formatRupees(bestDay.v)}` : '—'}</b></div>
            <div>Total<b>{formatRupees(kpi(sales, 'Net sales'))}</b></div>
            <div>Avg bill<b>{formatRupees(kpi(sales, 'Average bill'))}</b></div>
          </div>
        </div>

        <div className="card">
          <div className="hd"><h3>Best sellers</h3><button className="btn sm" onClick={() => go('reports')}>Reports</button></div>
          {products.length ? products.map((p, i) => (
            <div className="li" key={i}>
              <Thumb />
              <div className="t"><b>{String(p['name'])}</b><small>{formatRupees(Number(p['sales'] ?? 0))}</small><Progress pct={(Number(p['pieces'] ?? 0) / topPieces) * 100} i={i} /></div>
              <b className="n">{Number(p['pieces'] ?? 0)}</b>
            </div>
          )) : <div className="empty">No sales in this period</div>}
        </div>

        <div className="card">
          <div className="hd"><h3>Payment mix</h3></div>
          {mix.length ? <Donut parts={mix} centre={`${mix[0]!.pct}%`} sub={mix[0]!.label} /> : <div className="empty" style={{ padding: '14px 0' }}>No sales</div>}
          <div className="hd" style={{ marginTop: 8 }}><h3>Low stock</h3><button className="btn sm" onClick={() => go('stock')}>View all</button></div>
          {lowList.length ? lowList.map((s) => (
            <div className="li" key={s.variantId}>
              <Thumb />
              <div className="t"><b>{s.label}</b><div><span className={`sz ${s.qty <= 0 ? 'out' : 'low'}`}>{s.qty <= 0 ? 'Out of stock' : `${s.qty} left`}</span></div></div>
            </div>
          )) : <div className="empty" style={{ padding: '10px 0' }}>{low ? 'Nothing is low' : 'Loading…'}</div>}
        </div>
      </div>

      <div className="card">
        <div className="hd"><h3>Today's bills</h3><button className="btn sm" onClick={() => go('bills')}>All bills</button></div>
        {bills?.length ? (
          <div className="tw"><table>
            <thead><tr><th>Bill</th><th>Customer</th><th className="r">Amount</th><th>Paid by</th><th>Time</th><th>Status</th></tr></thead>
            <tbody>{bills.slice(0, 5).map((b) => (
              <tr key={b.id} className="click" onClick={() => go('bills', 'bill:' + b.id)}>
                <td><b className="mono">{b.no}</b></td><td>{b.customerName ?? 'Walk-in'}</td>
                <td className="r num"><b>{formatRupees(b.grand)}</b></td><td>{b.modes.map(modeName).join(' + ')}</td><td className="muted">{fmtDate(b.at)}</td>
                <td>{b.type === 'return' ? <span className="chip warn">Return</span> : b.status === 'cancelled' ? <span className="chip bad">Cancelled</span> : <span className="chip good">Paid</span>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        ) : <div className="empty">{bills ? 'No bills yet today' : 'Loading…'}</div>}
      </div>
    </>
  )
}
