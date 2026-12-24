import { useEffect, useState } from 'react'
import type { ReportDto, ReportPeriod } from '@shared/reports'
import type { BillListRow } from '@shared/bills'
import { formatRupees } from '@shared/money'
import { useMsg } from '../ui'
import { Icon } from '../components/Icon'

/** The Reports screen as in the prototype: the period, four figures, the sales bars, best sellers and the latest bills. */
const PERIODS = [['today', 'Today'], ['7', '7 days'], ['30', 'This month']] as const

const modeName = (m: string): string => (m === 'upi' ? 'UPI' : m === 'credit_note' ? 'Credit note' : m.charAt(0).toUpperCase() + m.slice(1))
const kpi = (r: ReportDto | null, label: string): number => { const v = r?.kpis.find((k) => k.label === label)?.value; return typeof v === 'number' ? v : 0 }
const rowsOf = (r: ReportDto | null, id: string) => r?.tables.find((t) => t.id === id)?.rows ?? []
const dayKey = (d: Date): string => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
const daysAgo = (n: number): Date => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d }
const sameDay = (a: Date, b: Date): boolean => a.toDateString() === b.toDateString()

export function Reports() {
  const [period, setPeriod] = useState<ReportPeriod>('today')
  const [sales, setSales] = useState<ReportDto | null>(null)
  const [best, setBest] = useState<ReportDto | null>(null)
  const [staff, setStaff] = useState<ReportDto | null>(null)
  const [gst, setGst] = useState<ReportDto | null>(null)
  const [bills, setBills] = useState<BillListRow[]>([])
  const [failed, setFailed] = useState('')
  const { run, setMsg, node } = useMsg()

  useEffect(() => {
    let stale = false
    setSales(null); setFailed('')
    Promise.all([
      window.api.reports.get('sales', period), window.api.reports.get('best', period), window.api.reports.get('staff', period), window.api.reports.get('gst', period),
      window.api.bills.list(period === 'today' ? 'today' : period === '7' ? '7' : 'all')
    ]).then(([s, b, st, g, bl]) => {
      if (stale) return
      const since = period === '30' ? daysAgo(30).getTime() : 0
      setBest(b); setStaff(st); setGst(g); setBills(bl.filter((x) => new Date(x.at).getTime() >= since).slice(0, 6)); setSales(s)
    }).catch((e: unknown) => { if (!stale) setFailed(e instanceof Error ? e.message : 'Could not load the report.') })
    return () => { stale = true }
  }, [period])

  async function save(kind: 'Excel' | 'PDF') {
    const path = await run(() => (kind === 'Excel' ? window.api.reports.exportExcel('sales', period, 30) : window.api.reports.exportPdf('sales', period, 30)))
    if (path) setMsg({ ok: true, text: `${kind} saved.` })
    else if (path === null) setMsg(null) // cancelled
  }

  const bar = (
    <div className="row rbar">
      <div className="rseg" role="tablist" aria-label="Period">
        {PERIODS.map(([k, l]) => <button key={k} role="tab" aria-selected={period === k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}
      </div>
      <span className="grow" />
      <button className="btn" onClick={() => void save('Excel')}>Export</button>
      <button className="btn" onClick={() => void save('PDF')}><Icon name="print" />Print</button>
    </div>
  )
  if (failed) return <div className="rpage">{bar}<div className="banner bad">{failed}</div></div>
  if (!sales || !best || !staff || !gst) return <div className="rpage">{bar}{node}<div className="empty">Loading…</div></div>

  const net = kpi(sales, 'Net sales')
  const profit = kpi(best, 'Profit (est.)')
  const disc = rowsOf(staff, 'staff').reduce((a, s) => a + Number(s['disc'] ?? 0), 0)
  const tax = gst.tables[0]?.total, gstTotal = Number(tax?.['cgst'] ?? 0) + Number(tax?.['sgst'] ?? 0)

  // sales bars: every day of the last 7 (none = 0); otherwise the days that had sales
  const days = rowsOf(sales, 'days')
  let bars: { label: string; value: number }[]
  if (period === 'today') bars = [{ label: 'Today', value: net }]
  else if (period === '7') {
    const m = new Map(days.map((d) => [String(d['day']), Number(d['sales'] ?? 0)]))
    bars = [6, 5, 4, 3, 2, 1, 0].map((n) => { const d = daysAgo(n); return { label: d.toLocaleDateString('en-IN', { weekday: 'short' }), value: m.get(dayKey(d)) ?? 0 } })
  } else bars = [...days].reverse().map((d) => ({ label: String(d['day'] ?? '').split(' ').slice(0, 2).join(' '), value: Number(d['sales'] ?? 0) }))
  const max = Math.max(1, ...bars.map((b) => b.value))
  const top = rowsOf(best, 'products').slice(0, 5)

  const status = (b: BillListRow): [string, string] =>
    b.status === 'cancelled' ? ['Cancelled', 'bad'] : b.type === 'return' ? ['Refunded', 'warn'] : b.due > 0 ? ['Unpaid', 'warn'] : ['Paid', 'good']
  const when = (at: string): string => { const d = new Date(at); return sameDay(d, new Date()) ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) }

  return (
    <div className="rpage">
      {bar}
      {node}
      <div className="rstats">
        <div className="card rstat"><small>Net sales</small><b>{formatRupees(net)}</b></div>
        <div className="card rstat"><small>Profit (est.)</small><b>{formatRupees(profit)}</b></div>
        <div className="card rstat"><small>Discounts given</small><b>{formatRupees(disc)}</b></div>
        <div className="card rstat"><small>GST collected</small><b>{formatRupees(gstTotal)}</b></div>
      </div>

      <div className="rtwo">
        <div className="card rbox">
          <h3>Sales</h3>
          {net > 0 || bars.some((b) => b.value > 0) ? (
            <div className="rbars">{bars.map((b, i) => <div key={i}><i style={{ height: `${Math.round((Math.max(b.value, 0) / max) * 100)}%` }} title={formatRupees(b.value)} />{b.label}</div>)}</div>
          ) : <div className="empty" style={{ padding: '40px 0' }}>No sales in this period</div>}
        </div>
        <div className="card rbox">
          <h3>Best sellers</h3>
          {top.length ? top.map((p) => <div className="rbs" key={String(p['name'])}><span>{String(p['name'])}</span><b>{Number(p['pieces'] ?? 0)} pcs</b></div>) : <div className="empty" style={{ padding: '40px 0' }}>No sales in this period</div>}
        </div>
      </div>

      <div className="card rtable">
        <table>
          <thead><tr><th>Bill</th><th>Customer</th><th>Items</th><th>Amount</th><th>Payment</th><th>Time</th><th>Status</th></tr></thead>
          <tbody>
            {bills.length ? bills.map((b) => { const [st, tone] = status(b); return (
              <tr key={b.id}><td><b>{b.no}</b></td><td>{b.customerName ?? 'Walk-in'}</td><td>{b.items}</td><td><b>{formatRupees(b.grand)}</b></td>
                <td>{b.modes.map(modeName).join(' + ') || '—'}</td><td className="muted">{when(b.at)}</td><td><span className={`chip ${tone}`}>{st}</span></td></tr>
            ) }) : <tr><td colSpan={7} className="empty">No bills in this period</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
