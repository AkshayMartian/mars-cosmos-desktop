import { useEffect, useRef, useState } from 'react'
import { formatRupees, toPaise } from '@shared/money'
import { DUPLICATE_PURCHASE, type PurchaseRow, type SupplierDto, type VariantSearchRow } from '@shared/catalogue'
import { BillFileField, fmtDay, num, useMsg, useScanFocus, type BillFile } from '../ui'
import { SupplierModal } from './SupplierModal'
import { SupplierDetails } from '../components/SupplierDetails'
import { Icon } from '../components/Icon'

interface Line { v: VariantSearchRow; qty: string; cost: string; bunch?: string }
const today = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function StockIn({ intent, onNewProduct, canAddProduct, onStickers, back }: { intent?: string; onNewProduct: () => void; canAddProduct: boolean; onStickers: (purchaseId: string) => void; back?: { label: string; go: () => void } }) {
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([])
  const [supplierId, setSupplierId] = useState('')
  const [billNo, setBillNo] = useState('')
  const [billDate, setBillDate] = useState(today())
  const [billFile, setBillFile] = useState<BillFile | null>(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<VariantSearchRow[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [recent, setRecent] = useState<PurchaseRow[]>([])
  // the list of purchase bills first (as in the prototype); "Add Purchase Bill" opens the form. Coming from another screen to add stock opens the form.
  const [form, setForm] = useState(!!back || intent === 'form')
  const [search, setSearch] = useState('')
  const [dlg, setDlg] = useState(false)
  const [busy, setBusy] = useState(false)
  const scan = useRef<HTMLInputElement>(null)
  useScanFocus(scan)
  const { run, setMsg, node } = useMsg()

  const loadSuppliers = () => run(() => window.api.stock.suppliers()).then((s) => { if (s) { setSuppliers(s); setSupplierId((cur) => cur || s[0]?.id || '') } })
  const loadRecent = () => run(() => window.api.stock.recent(200)).then((r) => r && setRecent(r))
  useEffect(() => { void loadSuppliers(); void loadRecent() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!q.trim()) return setResults([])
    let stale = false
    void window.api.stock.search(q).then((r) => { if (!stale) setResults(r) }, () => undefined)
    return () => { stale = true }
  }, [q])

  function add(v: VariantSearchRow) {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.v.id === v.id)
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: String(num(l.qty) + 1) } : l))
      return [...ls, { v, qty: '1', cost: String(v.cost / 100) }]
    })
    setQ(''); setResults([])
    scan.current?.focus()
  }

  /** Enter looks the text up again itself, so a fast scanner never adds an out-of-date result. */
  async function scanEnter() {
    const found = await run(() => window.api.stock.search(q))
    if (!found) return
    // one match (a scan) is added at once; several stay listed to be picked
    if (found.length === 1) add(found[0]!)
    else if (found.length > 1) setResults(found)
    else if (q.trim()) { setMsg({ ok: false, text: `No item found for "${q.trim()}". New product? Use "+ New product".` }); setQ("") }
  }

  const pieces = lines.reduce((a, l) => a + num(l.qty), 0)
  const value = lines.reduce((a, l) => a + num(l.qty) * toPaise(l.cost), 0)

  async function save() {
    setBusy(true)
    const input = { supplierId: supplierId || null, billNo, billDate, billFile: billFile?.file ?? null, lines: lines.map((l) => ({ variantId: l.v.id, qty: num(l.qty), cost: toPaise(l.cost), ...(num(l.bunch ?? '') >= 2 ? { bunchSize: Math.floor(num(l.bunch ?? '')) } : {}) })) }
    // the same supplier bill number again: ask before saving it twice
    const r = await run(async () => {
      try { return await window.api.stock.in(input) } catch (e) {
        if (e instanceof Error && e.message.startsWith(DUPLICATE_PURCHASE) && window.confirm(`${e.message} Save it again anyway?`)) return window.api.stock.in({ ...input, allowDuplicate: true })
        throw e
      }
    })
    setBusy(false)
    if (!r) return
    setLines([]); setBillNo(''); setBillFile(null)
    await loadRecent()
    setMsg({ ok: true, text: `Saved: ${r.qty} pieces added to stock.` })
    if (!back) setForm(false)
  }

  const supplier = suppliers.find((s) => s.id === supplierId)

  if (!form) {
    const needle = search.trim().toLowerCase()
    const rows = recent.filter((p) => !needle || `${p.supplier ?? ''} ${p.billNo ?? ''}`.toLowerCase().includes(needle))
    return (
      <div className="rpage">
        {node}
        <div className="row rbar">
          <div className="pfield"><Icon name="srch" /><input aria-label="Search bill or party" placeholder="Search bill or party…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <span className="grow" />
          <button className="btn p" onClick={() => setForm(true)}>+ Add Purchase Bill</button>
        </div>
        <div className="card rtable">
          <table>
            <thead><tr><th>Date</th><th>Bill No.</th><th>Party Name</th><th className="r">Total</th><th /></tr></thead>
            <tbody>
              {rows.length ? rows.map((p) => (
                <tr key={p.id}>
                  <td>{fmtDay(p.at)}</td>
                  <td><b>{p.billNo ?? '—'}</b><div className="muted" style={{ fontSize: 12 }}>{p.qty} pcs</div></td>
                  <td>{p.supplier ?? 'No supplier'}</td>
                  <td className="r"><b>{formatRupees(p.total)}</b></td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {p.hasBill && <button className="btn sm" onClick={() => void run(() => window.api.stock.openBill(p.id))}>View bill</button>}{' '}
                    <button className="btn sm" onClick={() => onStickers(p.id)}>Stickers</button>
                  </td>
                </tr>
              )) : <tr><td colSpan={5} className="empty">No purchase bills found</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="head">
        <h1>Purchase</h1>
        {!back && <button className="btn sm" onClick={() => setForm(false)}>&larr; Back to purchase bills</button>}
        {canAddProduct ? <button className="btn" onClick={onNewProduct}>+ New product</button> : <span />}
        {back && <button className="btn sm" data-back onClick={back.go}>&larr; Back to {back.label}</button>}
      </div>
      {node}
      {dlg && <SupplierModal onClose={() => setDlg(false)} onSaved={async (s) => { setDlg(false); await loadSuppliers(); setSupplierId(s.id); setMsg({ ok: true, text: 'Supplier added.' }) }} />}
      <div className="cols">
        <div className="panel">
          <div className="row">
            <div className="f">
              <label htmlFor="pi-s">Supplier</label>
              <select id="pi-s" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">— none —</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <button className="btn" onClick={() => setDlg(true)}>+ Supplier</button>
            <div className="f"><label htmlFor="pi-b">Supplier bill no</label><input id="pi-b" value={billNo} onChange={(e) => setBillNo(e.target.value)} /></div>
            <div className="f"><label htmlFor="pi-d">Bill date</label><input id="pi-d" type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} /></div>
            <BillFileField value={billFile} onChange={setBillFile} onError={(text) => setMsg({ ok: false, text })} />
          </div>
          {supplier && <SupplierDetails s={supplier} />}
          <div className="f">
            <label htmlFor="piq">Scan or search item</label>
            <input id="piq" placeholder="Scan a sticker, or type name, category, colour…" ref={scan} onFocus={(e) => e.target.select()} className="big" autoComplete="off" autoFocus value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void scanEnter() } }} />
          </div>
          {results.length > 0 && (
            <div className="results">
              {results.map((v) => (
                <button key={v.id} onClick={() => add(v)}><span>{v.label}</span><span className="sub num">{v.barcode} · stock {v.stock}</span></button>
              ))}
            </div>
          )}
          {lines.length ? (
            <div className="tw">
              <table>
                <thead><tr><th>Item</th><th className="r">In stock</th><th>Qty</th><th>Bunch of</th><th>Cost ₹</th><th /></tr></thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={l.v.id}>
                      <td>{l.v.label}<div className="sub mono">{l.v.barcode}</div></td>
                      <td className="r num">{l.v.stock}</td>
                      <td><input type="number" min="1" aria-label="Quantity" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /></td>
                      <td>
                        <input type="number" min="2" max="500" placeholder="single" aria-label="Pieces per bunch" value={l.bunch ?? ''} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, bunch: e.target.value } : x)))} />
                        {num(l.bunch ?? '') >= 2 && <div className="sub">{Math.floor(num(l.qty) / Math.floor(num(l.bunch ?? '')))} bunch(es) + {num(l.qty) % Math.floor(num(l.bunch ?? ''))} single</div>}
                      </td>
                      <td><input type="number" min="0" aria-label="Cost" value={l.cost} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, cost: e.target.value } : x)))} /></td>
                      <td><button className="btn sm" aria-label="Remove" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <div className="empty">Scan or search items to add them.</div>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="panel">
            <div className="tot">
              <span>Lines</span><span className="num">{lines.length}</span>
              <span>Pieces</span><span className="num">{pieces}</span>
              <span className="g">Cost value</span><span className="g">{formatRupees(value)}</span>
            </div>
            <button className="btn p lg block" disabled={!pieces || busy} onClick={() => void save()}>Save stock in</button>
          </div>
          <div className="panel">
            <h2>Recent purchases</h2>
            {recent.length ? recent.map((p) => (
              <div key={p.id} className="row" style={{ justifyContent: 'space-between' }}>
                <span>{p.supplier ?? 'No supplier'} · {p.billNo ?? '—'}<br /><span className="sub">{fmtDay(p.at)} · {p.qty} pcs</span></span>
                <span className="row" style={{ flexWrap: 'nowrap' }}>
                  {p.hasBill && <button className="btn sm" onClick={() => void run(() => window.api.stock.openBill(p.id))}>View bill</button>}
                  <button className="btn sm" onClick={() => onStickers(p.id)}>Stickers</button>
                </span>
              </div>
            )) : <div className="hint">None yet.</div>}
          </div>
        </div>
      </div>
    </>
  )
}
