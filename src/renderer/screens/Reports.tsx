import { useEffect, useMemo, useState } from 'react'
import { DEAD_DAYS, REPORT_PERIODS, REPORT_TABS, chipTone, fmtCell, type ReportDto, type ReportPeriod, type ReportTab, type ReportTable } from '@shared/reports'
import { formatRupees } from '@shared/money'
import type { ProductListRow } from '@shared/catalogue'
import { useMsg } from '../ui'
import { CountUp, Kpi, Pills, Progress, Thumb } from '../components/Parts'
import { Icon } from '../components/Icon'
import { TopTabs } from '../components/TopTabs'
import { Donut, StackBar, TrendChart, shares, type Point } from '../charts/Charts'

/* The Sales report is shown as the "Overview" (the MARS POS design); the other reports keep their tables. */
const TAB_LABEL: Record<ReportTab, string> = Object.fromEntries(REPORT_TABS.map(([k, l]) => [k, k === 'sales' ? 'Overview' : l])) as Record<ReportTab, string>
const OVERVIEW_PERIODS = [['today', 'Today'], ['7', '7 days'], ['30', '30 days']] as const

export function Reports() {
  const [tab, setTab] = useState<ReportTab>('sales')
  const [period, setPeriod] = useState<ReportPeriod>('7')
  const [dead, setDead] = useState(30)
  const [r, setR] = useState<ReportDto | null>(null)
  const { run, setMsg, node } = useMsg()

  useEffect(() => {
    if (tab === 'sales') return
    let stale = false
    setR(null)
    void run(() => window.api.reports.get(tab, period, dead)).then((d) => { if (!stale && d) setR(d) })
    return () => { stale = true }
  }, [tab, period, dead, run])

  async function save(kind: 'Excel' | 'PDF') {
    const path = await run(() => (kind === 'Excel' ? window.api.reports.exportExcel(tab, period, dead) : window.api.reports.exportPdf(tab, period, dead)))
    if (path) setMsg({ ok: true, text: `${kind} saved: ${path}` })
    else if (path === null) setMsg(null) // cancelled
  }

  const usesPeriod = !['dead', 'stock', 'size'].includes(tab)
  const overview = tab === 'sales'
  // the overview offers Today / 7 days / 30 days; coming back from "Last 12 months" picks 30 days
  const pickTab = (k: ReportTab) => { setTab(k); if (k === 'sales' && period === '365') setPeriod('30') }

  return (
    <>
      <div className="tabs rtabs" role="tablist">{REPORT_TABS.map(([k]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => pickTab(k)}>{TAB_LABEL[k]}</button>)}</div>
      <div className="row rbar">
        {usesPeriod && (overview
          ? <TopTabs label="Period" value={period as (typeof OVERVIEW_PERIODS)[number][0]} options={OVERVIEW_PERIODS} onChange={setPeriod} />
          : <TopTabs label="Period" value={period} options={REPORT_PERIODS} onChange={setPeriod} />)}
        {tab === 'dead' && <Pills label="Not sold in" value={String(dead)} options={DEAD_DAYS.map((d) => [String(d), `Not sold in ${d} days`] as const)} onChange={(v) => setDead(Number(v))} />}
        <span className="grow" />
        <button className="btn" onClick={() => void save('Excel')}>Export Excel</button>
        <button className="btn" onClick={() => void save('PDF')}><Icon name="print" />Print / PDF</button>
      </div>
      {node}
      {overview ? <Overview period={period} /> : (
        <div className="panel">
          {!r ? <div className="empty">Loading…</div> : (
            <>
              {r.kpis.length > 0 && (
                <div className="kpis">{r.kpis.map((k) => <div key={k.label} className="kpi lift"><span>{k.label}</span><b>{typeof k.value === 'number' ? <CountUp value={k.value} format={(n) => fmtCell({ kind: k.kind }, n)} /> : fmtCell({ kind: k.kind }, k.value)}</b></div>)}</div>
              )}
              {r.hint && tab === 'size' && <p className="hint">{r.hint}</p>}
              <div className={r.even ? 'cols even' : undefined} style={r.even ? undefined : { display: 'flex', flexDirection: 'column', gap: 10 }}>
                {r.tables.map((t) => <Table key={t.id} t={t} />)}
              </div>
              {r.hint && tab !== 'size' && <div className="hint">{r.hint}</div>}
            </>
          )}
        </div>
      )}
    </>
  )
}

/* ---------- overview ---------- */

const modeName = (m: string): string => (m === 'upi' ? 'UPI' : m === 'credit note' ? 'Credit note' : m.charAt(0).toUpperCase() + m.slice(1))
const kpi = (r: ReportDto | null, label: string): number => { const v = r?.kpis.find((k) => k.label === label)?.value; return typeof v === 'number' ? v : 0 }
const rowsOf = (r: ReportDto | null, id: string) => r?.tables.find((t) => t.id === id)?.rows ?? []
const dayKey = (d: Date): string => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
const daysAgo = (n: number): Date => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d }
const shortRupees = (paise: number): string => {
  const r = paise / 100
  if (Math.abs(r) >= 100000) return `₹${(r / 100000).toFixed(1).replace(/\.0$/, '')}L`
  if (Math.abs(r) >= 1000) return `₹${(r / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `₹${Math.round(r)}`
}

/**
 * Overview (the Sales report as in the design): net sales against the period before, bills, discounts given, returns; the
 * sales trend, payment mix and sales by category; the most and least selling items. All from the existing reports.
 */
function Overview({ period }: { period: ReportPeriod }) {
  const [sales, setSales] = useState<ReportDto | null>(null)
  const [best, setBest] = useState<ReportDto | null>(null)
  const [staff, setStaff] = useState<ReportDto | null>(null)
  const [month, setMonth] = useState<ReportDto | null>(null)
  const [products, setProducts] = useState<ProductListRow[]>([])
  const [photos, setPhotos] = useState<Record<string, string | null>>({})
  const [failed, setFailed] = useState('')

  useEffect(() => {
    let stale = false
    setSales(null); setBest(null); setStaff(null)
    Promise.all([window.api.reports.get('sales', period), window.api.reports.get('best', period), window.api.reports.get('staff', period)])
      .then(([s, b, st]) => { if (!stale) { setSales(s); setBest(b); setStaff(st) } })
      .catch((e: unknown) => { if (!stale) setFailed(e instanceof Error ? e.message : 'Could not load the report.') })
    return () => { stale = true }
  }, [period])
  // the last 30 days per day, for "vs previous"; the products, for photos and categories
  useEffect(() => {
    void window.api.reports.get('sales', '30').then(setMonth, () => undefined)
    void window.api.catalogue.products().then(setProducts, () => undefined)
  }, [])

  const byName = useMemo(() => {
    const m = new Map<string, ProductListRow | null>()
    for (const p of products) m.set(p.name, m.has(p.name) ? null : p)
    return m
  }, [products])
  const sold = rowsOf(best, 'products')
  const most = sold.slice(0, 5)
  const least = [...sold].sort((a, b) => Number(a['pieces'] ?? 0) - Number(b['pieces'] ?? 0)).slice(0, 5)

  // photos of the products shown, read once each
  useEffect(() => {
    const ids = [...most, ...least].map((p) => byName.get(String(p['name']))?.id).filter((id): id is string => !!id && !(id in photos))
    for (const id of new Set(ids)) {
      setPhotos((m) => ({ ...m, [id]: null }))
      void window.api.catalogue.photos(id).then((ph) => setPhotos((m) => ({ ...m, [id]: ph.find((x) => x.dataUrl)?.dataUrl ?? null })), () => undefined)
    }
  }, [most, least, byName, photos])
  const photoOf = (name: string): string | null => { const id = byName.get(name)?.id; return id ? photos[id] ?? null : null }

  if (failed) return <div className="banner bad">{failed}</div>
  if (!sales || !best || !staff) return <div className="empty">Loading…</div>

  const net = kpi(sales, 'Net sales')
  // the same number of days just before this period, from the last 30 days per day (Today → yesterday, 7 days → the 7 before)
  const perDay = new Map(rowsOf(month, 'days').map((d) => [String(d['day']), Number(d['sales'] ?? 0)]))
  const span = period === 'today' ? 1 : period === '7' ? 7 : 0
  const prev = span && month ? Array.from({ length: span }, (_, i) => perDay.get(dayKey(daysAgo(span + i))) ?? 0).reduce((a, b) => a + b, 0) : null
  const netNote = prev ? `${net >= prev ? '▲' : '▼'} ${Math.abs(((net - prev) / prev) * 100).toFixed(1)}% vs previous` : `${kpi(sales, 'Bills')} bills`
  const disc = rowsOf(staff, 'staff').reduce((a, s) => a + Number(s['disc'] ?? 0), 0)
  const returns = Math.abs(kpi(sales, 'Returns'))

  // sales trend: every day of the last 7 (none = 0); otherwise the days that had sales
  const days = rowsOf(sales, 'days')
  let points: Point[]
  if (period === 'today') points = [{ label: 'Today', value: net }]
  else if (period === '7') {
    const m = new Map(days.map((d) => [String(d['day']), Number(d['sales'] ?? 0)]))
    points = [6, 5, 4, 3, 2, 1, 0].map((n) => { const d = daysAgo(n); return { label: d.toLocaleDateString('en-IN', { weekday: 'short' }), value: m.get(dayKey(d)) ?? 0 } })
  } else points = [...days].reverse().map((d) => ({ label: String(d['day'] ?? '').split(' ').slice(0, 2).join(' '), value: Number(d['sales'] ?? 0) }))

  const modes = rowsOf(sales, 'modes')
  const modePct = shares(modes, (m) => Number(m['amount'] ?? 0))
  const mix = modes.map((m, i) => ({ label: modeName(String(m['mode'] ?? '')), pct: modePct[i]! }))

  const cat = new Map<string, number>()
  for (const p of sold) { const c = byName.get(String(p['name']))?.categoryName || 'Other'; cat.set(c, (cat.get(c) ?? 0) + Number(p['sales'] ?? 0)) }
  const catList = [...cat.entries()].sort((a, b) => b[1] - a[1])
  const catParts = catList.length > 4 ? [...catList.slice(0, 3), ['Others', catList.slice(3).reduce((a, c) => a + c[1], 0)] as [string, number]] : catList
  const catPct = shares(catParts, (c) => c[1])
  const top = Number(most[0]?.['pieces'] ?? 0) || 1

  const ItemRow = ({ p, i, muted }: { p: Record<string, unknown>; i: number; muted?: boolean }) => {
    const name = String(p['name'])
    return (
      <div className="li rli">
        <Thumb src={photoOf(name)} size={52} />
        <div className="t"><b>{name}</b><Progress pct={(Number(p['pieces'] ?? 0) / top) * 100} i={i} muted={muted} /></div>
        <b className="n">{Number(p['pieces'] ?? 0)}</b>
      </div>
    )
  }

  return (
    <>
      <div className="kpis">
        <Kpi label="Net sales" value={net} format={formatRupees} note={netNote} />
        <Kpi label="Bills" value={kpi(sales, 'Bills')} format={(n) => n.toLocaleString('en-IN')} note={`Avg ${formatRupees(kpi(sales, 'Average bill'))} / bill`} />
        <Kpi label="Discounts given" value={disc} format={formatRupees} note={net > 0 ? `${((disc / net) * 100).toFixed(1)}% of sales` : 'No sales'} tone={disc > 0 ? 'bad' : undefined} />
        <Kpi label="Returns" value={returns} format={formatRupees} note={returns ? `${((returns / Math.max(net + returns, 1)) * 100).toFixed(1)}% of sales` : 'No returns'} tone={returns ? 'bad' : undefined} />
      </div>

      <div className="g2">
        <div className="card">
          <div className="hd"><h3>Sales trend</h3><div className="legend"><span><i style={{ background: 'var(--bar1)' }} />Net sales</span></div></div>
          <TrendChart points={points} kind="bars" />
        </div>
        <div className="card">
          <div className="hd"><h3>Payment mix</h3></div>
          {mix.length ? <StackBar parts={mix} /> : <div className="empty" style={{ padding: '12px 0' }}>No sales</div>}
          <div className="hd" style={{ marginTop: 16 }}><h3>By category</h3></div>
          {catParts.length
            ? <Donut parts={catParts.map(([label], i) => ({ label, pct: catPct[i]! }))} centre={`${catList.length} cat${catList.length === 1 ? '' : 's'}`} sub={shortRupees(catList.reduce((x, c) => x + c[1], 0))} />
            : <div className="empty" style={{ padding: '12px 0' }}>No sales</div>}
        </div>
      </div>

      <div className="rg">
        <div className="card">
          <div className="hd"><h3>Most selling</h3><span className="chip good">Reorder these</span></div>
          {most.length ? most.map((p, i) => <ItemRow key={String(p['name'])} p={p} i={i} />) : <div className="empty">No sales in this period</div>}
        </div>
        <div className="card">
          <div className="hd"><h3>Least selling</h3><span className="chip warn">Run an offer</span></div>
          {least.length ? least.map((p, i) => <ItemRow key={String(p['name'])} p={p} i={i} muted />) : <div className="empty">No sales in this period</div>}
        </div>
      </div>
    </>
  )
}

function Table({ t }: { t: ReportTable }) {
  return (
    <div className="tw"><table>
      <thead><tr>{t.columns.map((c) => <th key={c.key} className={c.right ? 'r' : undefined}>{c.label}</th>)}</tr></thead>
      <tbody>
        {t.rows.length ? t.rows.map((row, i) => (
          <tr key={i}>{t.columns.map((c) => (
            <td key={c.key} className={[c.right ? 'r num' : '', c.kind === 'mono' ? 'mono' : ''].join(' ').trim() || undefined}>
              {c.kind === 'chip' ? <span className={`chip ${chipTone(row[c.key] ?? null)}`}>{row[c.key]}</span> : fmtCell(c, row[c.key] ?? null)}
            </td>
          ))}</tr>
        )) : <tr><td colSpan={t.columns.length} className="empty">{t.empty}</td></tr>}
        {t.total && (
          <tr>{t.columns.map((c) => <td key={c.key} className={c.right ? 'r num' : undefined}><b>{c.key in t.total! ? fmtCell(c, t.total![c.key] ?? null) : ''}</b></td>)}</tr>
        )}
      </tbody>
    </table></div>
  )
}
