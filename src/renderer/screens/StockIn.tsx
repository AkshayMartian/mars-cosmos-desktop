import { useEffect, useMemo, useRef, useState } from 'react'
import { formatRupees, toPaise } from '@shared/money'
import { DUPLICATE_PURCHASE, type CategoryDto, type ProductListRow, type PurchaseRow, type SupplierDto } from '@shared/catalogue'
import { fmtDay, num, pickPhoto, useMsg } from '../ui'
import { Garment } from '../components/Garment'
import { SupplierModal } from './SupplierModal'
import { QuickAddCategory } from './CategoriesModal'
import { Icon } from '../components/Icon'
import { ColourPalette } from '../components/ColourPalette'
import { colourOf, setShades } from '../colourDot'

/** One row of the purchase bill: an item of a category and the pieces received per size, with its purchase and sales price. */
interface Line {
  catId: string
  /** the item: a product id, 'new' (made when the bill is saved), or '' (none chosen yet) */
  pid: string
  colour: string
  name: string       // new item: its name
  internal: string   // new item: your own name or code for it (optional)
  sizesText: string  // new item: "S, M, L"
  qty: Record<string, string>
  cost: string       // ₹
  sell: string       // ₹
  gstOn: boolean     // new item: GST applies (off = 0%)
  gst: string        // new item: GST % (empty = follow the category)
  photo: { file: string; dataUrl: string; name: string } | null // new item: its picture (kept under the item's colour)
}
const gstOf = (l: Line): number | null => (!l.gstOn ? 0 : l.gst.trim() === '' ? null : Math.round(Number(l.gst)))
const newColour = (l: Line): string => l.colour.trim() || 'Plain'
const blankLine = (catId = ''): Line => ({ catId, pid: '', colour: '', name: '', internal: '', sizesText: 'S, M, L, XL', qty: {}, cost: '', sell: '', gstOn: true, gst: '', photo: null })
const today = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const sizesOf = (text: string): string[] => [...new Set(text.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))]
const rupees = (p: number): string => String(p / 100)

/** Purchase Bill: the list of bills first; "Add Purchase Bill" opens the form (items by category, pieces per size, payment). */
export function StockIn({ intent, onStickers, back }: { intent?: string; onStickers: (purchaseId: string) => void; back?: { label: string; go: () => void } }) {
  const [form, setForm] = useState(!!back || intent === 'form')
  const [recent, setRecent] = useState<PurchaseRow[]>([])
  const [search, setSearch] = useState('')
  const { run, setMsg, node } = useMsg()
  const loadRecent = () => run(() => window.api.stock.recent(200)).then((r) => r && setRecent(r))
  useEffect(() => { void loadRecent() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (form) {
    return (
      <PurchaseForm
        onCancel={() => { if (back) back.go(); else setForm(false) }}
        onSaved={(text, purchaseId) => {
          void loadRecent()
          if (purchaseId) return onStickers(purchaseId)
          setMsg({ ok: true, text })
          if (back) back.go(); else setForm(false)
        }}
      />
    )
  }

  const needle = search.trim().toLowerCase()
  const rows = recent.filter((p) => !needle || `${p.supplier ?? ''} ${p.billNo ?? ''}`.toLowerCase().includes(needle))
  return (
    <div className="rpage">
      {node}
      <div className="row rbar">
        <div className="pfield"><Icon name="srch" /><input aria-label="Search bill or party" placeholder="Search bill or party…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <span className="grow" />
        <button className="btn p" onClick={() => setForm(true)}><Icon name="plus" />Add Purchase Bill</button>
      </div>
      <div className="card rtable">
        <table>
          <thead><tr><th>Date</th><th>Bill No.</th><th>Party Name</th><th>Status</th><th className="r">Total</th><th className="r">Due Amount</th></tr></thead>
          <tbody>
            {rows.length ? rows.map((p) => (
              <tr key={p.id} className="hv">
                <td>{fmtDay(p.at)}</td>
                <td><b>{p.billNo ?? '—'}</b><div className="muted" style={{ fontSize: 12 }}>{p.qty} pcs</div></td>
                <td>{p.supplier ?? 'Cash purchase'}</td>
                <td><span className={`chip ${p.status === 'paid' ? 'good' : p.status === 'draft' ? '' : 'warn'}`}>{p.status === 'paid' ? 'Paid' : p.status === 'draft' ? 'Draft' : 'Open'}</span></td>
                <td className="r"><b>{formatRupees(p.total)}</b></td>
                <td className="r">{formatRupees(p.due)}</td>
              </tr>
            )) : <tr><td colSpan={6} className="empty">No purchase bills found</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function PurchaseForm({ onCancel, onSaved }: { onCancel: () => void; onSaved: (text: string, stickersFor?: string) => void }) {
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([])
  const [cats, setCats] = useState<CategoryDto[]>([])
  const [paletteFor, setPaletteFor] = useState<number | null>(null) // the row choosing a colour from the palette
  const [addCatFor, setAddCatFor] = useState<number | null>(null) // the row that asked for a new category
  const [products, setProducts] = useState<ProductListRow[]>([])
  const [party, setParty] = useState<SupplierDto | null>(null)
  const [partyText, setPartyText] = useState('')
  const [partyOpen, setPartyOpen] = useState(false)
  const [supDlg, setSupDlg] = useState<{ editing?: SupplierDto } | null>(null)
  const [billNo, setBillNo] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [paid, setPaid] = useState('')
  const [expense, setExpense] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const partyBox = useRef<HTMLDivElement>(null)
  const { run, setMsg, node } = useMsg()

  const loadSuppliers = () => run(() => window.api.stock.suppliers()).then((s) => s && setSuppliers(s))
  useEffect(() => {
    void loadSuppliers()
    void run(() => window.api.catalogue.categories()).then((c) => { if (c) { setCats(c); setLines((ls) => (ls.length ? ls : [blankLine(c[0]?.id)])) } })
    void run(() => window.api.catalogue.products('', '', false)).then((p) => p && setProducts(p))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const f = (e: MouseEvent) => { if (!partyBox.current?.contains(e.target as Node)) setPartyOpen(false) }
    window.addEventListener('mousedown', f)
    return () => window.removeEventListener('mousedown', f)
  }, [])

  const prodOf = (l: Line) => products.find((p) => p.id === l.pid) ?? null
  const sizesFor = (l: Line): string[] => (l.pid === 'new' ? sizesOf(l.sizesText) : prodOf(l)?.sizes ?? [])
  const lineQty = (l: Line): number => sizesFor(l).reduce((a, s) => a + num(l.qty[s] ?? ''), 0)
  const totals = useMemo(() => {
    const pcs = lines.reduce((a, l) => a + lineQty(l), 0)
    const sub = lines.reduce((a, l) => a + lineQty(l) * toPaise(l.cost), 0)
    return { pcs, sub, total: sub + toPaise(expense) }
  }, [lines, expense, products]) // eslint-disable-line react-hooks/exhaustive-deps
  const balance = Math.max(0, totals.total - toPaise(paid))

  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const chooseItem = (i: number, pid: string) => {
    const p = products.find((x) => x.id === pid)
    setLine(i, pid === 'new'
      ? { pid, colour: '', name: '', internal: '', qty: {}, cost: '', sell: '', gstOn: true, gst: '', photo: null }
      : { pid, colour: p?.colours[0] ?? '', qty: {}, cost: p?.cost != null ? rupees(p.cost) : '', sell: p ? rupees(p.mrp) : '' })
  }
  const partyMatches = suppliers.filter((s) => !partyText.trim() || s.name.toLowerCase().includes(partyText.toLowerCase()) || (s.mobile ?? '').includes(partyText))
  const note = (l: Line): { cost: string; sell: React.ReactNode } => {
    const p = prodOf(l)
    const cost = p?.cost != null && toPaise(l.cost) > 0 && toPaise(l.cost) !== p.cost ? `Last cost ${formatRupees(p.cost)}` : ''
    const below = toPaise(l.sell) > 0 && toPaise(l.cost) > 0 && toPaise(l.sell) <= toPaise(l.cost)
    const sell = below ? <span style={{ color: 'var(--bad)' }}>Below cost!</span> : p && toPaise(l.sell) > 0 && toPaise(l.sell) !== p.mrp ? `Was ${formatRupees(p.mrp)}` : ''
    return { cost, sell }
  }

  async function save(kind: 'save' | 'draft' | 'print') {
    const used = lines.filter((l) => lineQty(l) > 0)
    if (!totals.pcs) return setMsg({ ok: false, text: 'Enter pieces for at least one item.' })
    const big = used.find((l) => lineQty(l) > 500)
    if (big && !window.confirm(`${lineQty(big)} pieces on one row. Is that right?`)) return
    for (const l of used) {
      if (!l.pid) return setMsg({ ok: false, text: 'Choose the item for every row.' })
      if (l.pid === 'new' && !l.name.trim()) return setMsg({ ok: false, text: 'Enter the item name.' })
      if (l.pid === 'new' && !(toPaise(l.sell) > 0)) return setMsg({ ok: false, text: 'Enter the sales price for the new item.' })
    }
    const base = { supplierId: party?.id ?? null, billNo, dueDate, paid: toPaise(paid), expense: toPaise(expense), notes }
    setBusy(true)
    try {
      if (kind === 'draft') {
        const r = await run(() => window.api.stock.draft({ ...base, pcs: totals.pcs, items: used.length, subtotal: totals.sub }))
        if (r) onSaved('Saved as draft.')
        return
      }
      // the stock lines: an existing item's size and colour, or a new item made now
      const out: { variantId: string; qty: number; cost: number }[] = []
      const priced: { variantId: string; sell: number; cost: number }[] = []
      for (const l of used) {
        let pid = l.pid
        if (pid === 'new') {
          const cat = cats.find((c) => c.id === l.catId)
          const made = await run(() => window.api.catalogue.create({ name: l.name.trim(), brand: '', ...(l.internal.trim() ? { internalName: l.internal.trim() } : {}), categoryId: l.catId, mrp: toPaise(l.sell), salePrice: toPaise(l.sell), cost: toPaise(l.cost), sizes: sizesOf(l.sizesText), colours: [newColour(l)], opening: {}, ...(gstOf(l) !== null ? { gstRate: gstOf(l) } : {}), ...(l.photo ? { photos: { [newColour(l)]: l.photo.file } } : {}) }))
          if (!made) throw new Error(`Could not add ${l.name.trim()}${cat ? ` to ${cat.name}` : ''}.`)
          pid = made.id
        }
        const detail = await window.api.catalogue.product(pid)
        const colour = l.pid === 'new' ? newColour(l) : l.colour
        for (const s of sizesFor(l)) {
          const n = num(l.qty[s] ?? '')
          if (n <= 0) continue
          const v = detail.variants.find((x) => x.size === s && (x.colour === colour || !colour))
          if (!v) throw new Error(`${detail.name}: size ${s} does not exist${colour ? ` in ${colour}` : ''}. Add it to the item first.`)
          out.push({ variantId: v.id, qty: n, cost: toPaise(l.cost) })
          if (toPaise(l.sell) > 0 && toPaise(l.sell) !== v.mrp) priced.push({ variantId: v.id, sell: toPaise(l.sell), cost: toPaise(l.cost) })
        }
      }
      const input = { ...base, billDate: today(), lines: out }
      // the same supplier bill number again: ask before saving it twice
      const r = await run(async () => {
        try { return await window.api.stock.in(input) } catch (e) {
          if (e instanceof Error && e.message.startsWith(DUPLICATE_PURCHASE) && window.confirm(`${e.message} Save it again anyway?`)) return window.api.stock.in({ ...input, allowDuplicate: true })
          throw e
        }
      })
      if (!r) return
      for (const p of priced) await window.api.catalogue.prices(p.variantId, p.sell, p.sell, p.cost).catch(() => undefined)
      onSaved(`${r.qty} pcs added to stock. Purchase saved.`, kind === 'print' ? r.purchaseId : undefined)
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not save.' })
    } finally { setBusy(false) }
  }

  return (
    <div className="rpage" style={{ maxWidth: 1020 }}>
      <div className="row rbar">
        <button className="btn sm" onClick={onCancel}>‹ Back</button>
        <h2 style={{ fontSize: 19, margin: 0 }}>Create Purchase Bill</h2>
      </div>
      {node}
      {supDlg && <SupplierModal {...(supDlg.editing ? { editing: supDlg.editing } : {})} onClose={() => setSupDlg(null)}
        onSaved={async (s) => { setSupDlg(null); await loadSuppliers(); setParty(s); setPartyText(s.name); setPartyOpen(false) }} />}

      <div className="card pbox">
        <div className="pgrid4">
          <div style={{ position: 'relative' }} ref={partyBox}>
            <label className="pl first">Party Name <span className="opt">(optional)</span></label>
            <input className="pin" autoComplete="off" placeholder="Choose party or leave empty" value={partyText}
              onFocus={() => setPartyOpen(true)} onChange={(e) => { setPartyText(e.target.value); setParty(null); setPartyOpen(true) }} />
            {partyOpen && (
              <div className="pdd">
                {partyMatches.map((s) => (
                  <div key={s.id} className="pr" onClick={() => { setParty(s); setPartyText(s.name); setPartyOpen(false) }}>
                    <span>{s.name}{s.mobile ? <small> [{s.mobile}]</small> : null}</span>
                    <button className="pen" title="Edit party" aria-label={`Edit ${s.name}`} onClick={(e) => { e.stopPropagation(); setSupDlg({ editing: s }) }}>✎</button>
                  </div>
                ))}
                <button className="btn p addnew" onClick={() => setSupDlg({})}><Icon name="plus" />Add New</button>
              </div>
            )}
          </div>
          <div><label className="pl first">Bill No. <span className="opt">(optional)</span></label><input className="pin" placeholder="Supplier bill number" value={billNo} onChange={(e) => setBillNo(e.target.value)} /></div>
          <div><label className="pl first">Date</label><input className="pin" value={new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} disabled /></div>
          <div><label className="pl first">Due Date</label><input className="pin" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></div>
        </div>
      </div>

      {lines.map((l, i) => {
        const items = products.filter((p) => p.categoryId === l.catId)
        const p = prodOf(l)
        const sz = sizesFor(l)
        const n = lineQty(l)
        const profit = toPaise(l.sell) - toPaise(l.cost)
        const nt = note(l)
        return (
          <div className="card pbox" key={i}>
            <div className="prow1">
              <div><label className="pl first">Category</label>
                <div className="catrow"><select className="pin" aria-label="Category" value={l.catId} onChange={(e) => (e.target.value === '__new' ? setAddCatFor(i) : setLine(i, { ...blankLine(e.target.value) }))}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="__new">+ Add category…</option></select><button type="button" className="sqb" title="Add a category" aria-label="Add category" onClick={() => setAddCatFor(i)}><Icon name="plus" /></button></div></div>
              <div><label className="pl first">Item</label>
                <select className="pin" aria-label="Item" value={l.pid} onChange={(e) => chooseItem(i, e.target.value)}>
                  <option value="">Choose item…</option>
                  <option value="new">+ New item…</option>
                  {items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select></div>
              {l.pid !== 'new' && <button className="btn sm" style={{ height: 42 }} onClick={() => chooseItem(i, 'new')}><Icon name="plus" />New item</button>}
              {lines.length > 1 ? <button className="btn sm" style={{ height: 42 }} onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button> : null}
            </div>
            {l.pid === 'new' && (
              <div className="pgrid3" style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', rowGap: 16 }}>
                <div style={{ gridColumn: 'span 3' }}><label className="pl first">Item name</label><input className="pin" placeholder="e.g. Striped Polo" value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} /></div>
                <div style={{ gridColumn: 'span 3' }}><label className="pl first">Internal name <span className="opt">(optional)</span></label><input className="pin" maxLength={60} placeholder="Your own name or code" value={l.internal} onChange={(e) => setLine(i, { internal: e.target.value })} /></div>
                <div style={{ gridColumn: 'span 3' }}><label className="pl first">Item photo <span className="opt">(optional)</span></label>
                  <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'center' }}>
                    <div className="thumb" style={{ width: 42, height: 42, flex: 'none' }}>{l.photo ? <img src={l.photo.dataUrl} alt="Item photo" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 8 }} /> : <Garment kind={cats.find((c) => c.id === l.catId)?.icon} size={30} />}</div>
                    <button type="button" className="btn sm" style={{ height: 42 }} onClick={() => void run(() => pickPhoto()).then((p) => p && setLine(i, { photo: p }))}>{l.photo ? 'Change' : 'Add photo'}</button>
                    {l.photo && <button type="button" className="btn sm" style={{ height: 42 }} aria-label="Remove photo" onClick={() => setLine(i, { photo: null })}>✕</button>}
                  </div></div>
                <div style={{ gridColumn: 'span 3' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="pl first" htmlFor={`gst-${i}`}>GST %</label>
                    <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 500, fontSize: 13 }}><input type="checkbox" checked={l.gstOn} onChange={(e) => setLine(i, { gstOn: e.target.checked })} style={{ width: 'auto' }} /> GST applies</label>
                  </div>
                  <input id={`gst-${i}`} className="pin" type="number" min="0" max="28" step="1" disabled={!l.gstOn} value={l.gstOn ? l.gst : '0'} placeholder="Auto (by category)" onChange={(e) => setLine(i, { gst: e.target.value })} />
                </div>
                <div style={{ gridColumn: 'span 3' }}><label className="pl first">Colour <span className="opt">(optional)</span></label><div className="row" style={{ flexWrap: 'nowrap', alignItems: 'center' }}>
                    <span className="dot" aria-hidden style={{ width: 22, height: 22, flex: 'none', borderRadius: '50%', border: '1px solid var(--line, #ddd)', background: l.colour.trim() ? colourOf(l.colour.trim()) : 'transparent' }} />
                    <input className="pin" style={{ minWidth: 0, flex: 1 }} maxLength={40} placeholder="e.g. Blue" value={l.colour} onChange={(e) => setLine(i, { colour: e.target.value })} />
                    <button type="button" className="btn sm" style={{ height: 42 }} onClick={() => setPaletteFor(i)}>🎨 Palette</button>
                  </div></div>
                <div style={{ gridColumn: 'span 3' }}><label className="pl first">Sizes</label><input className="pin" placeholder="S, M, L, XL" value={l.sizesText} onChange={(e) => setLine(i, { sizesText: e.target.value, qty: {} })} /></div>
              </div>
            )}
            {p && p.colours.filter(Boolean).length > 1 && (
              <div style={{ maxWidth: 240, marginBottom: 12 }}><label className="pl first">Colour</label>
                <select className="pin" aria-label="Colour" value={l.colour} onChange={(e) => setLine(i, { colour: e.target.value })}>{p.colours.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
            )}
            {l.pid && (<>
              <div className="prow2" style={{ gridTemplateColumns: 'minmax(0, 1fr)', paddingBottom: 6 }}>
                <div><label className="pl first">Pieces received per size</label>
                  <div className="qgrid" style={{ gridTemplateColumns: 'repeat(auto-fill, 98px)', rowGap: 10 }}>
                    {sz.map((s) => <div key={s}>{s}<input className="pin" type="number" min="0" aria-label={`Pieces of size ${s}`} placeholder="0" value={l.qty[s] ?? ''} onChange={(e) => setLine(i, { qty: { ...l.qty, [s]: e.target.value } })} /></div>)}
                  </div></div>
              </div>
              <div className="prow3">
                <div><label className="pl first">Purchase price ₹ <span className="opt">(optional)</span></label>
                  <input className="pin" type="number" min="0" placeholder="Cost" value={l.cost} onChange={(e) => setLine(i, { cost: e.target.value })} />
                  <div className="muted pnote">{nt.cost}</div></div>
                <div><label className="pl first">Sales Price ₹</label>
                  <input className="pin" type="number" min="0" placeholder="MRP" value={l.sell} onChange={(e) => setLine(i, { sell: e.target.value })} />
                  <div className="muted pnote">{nt.sell}</div></div>
                <div><label className="pl first">Profit / pc</label>
                  <div className="pbig" style={{ fontSize: 14, justifyContent: 'flex-start', fontWeight: 800 }}>{toPaise(l.cost) > 0 && toPaise(l.sell) > 0 ? `${formatRupees(profit)} · ${Math.round((profit / toPaise(l.sell)) * 100)}%` : '—'}</div></div>
                <div style={{ textAlign: 'right' }}><label className="pl first">Total</label>
                  <div className="pbig">{formatRupees(n * toPaise(l.cost))}</div><span className="muted">{n} pcs</span></div>
              </div>
              </>
            )}
          </div>
        )
      })}
      {paletteFor !== null && <ColourPalette onClose={() => setPaletteFor(null)} onAdd={(name, hex) => void run(() => window.api.catalogue.saveColourShade(name, hex)).then((sh) => {
        const k = paletteFor
        setPaletteFor(null)
        if (!sh) return
        setShades(sh)
        setLines((ls) => ls.map((l, j) => (j === k ? { ...l, colour: name } : l)))
      })} />}
      {addCatFor !== null && <QuickAddCategory onClose={() => setAddCatFor(null)} onAdded={(c) => { setCats((x) => [...x, c]); const k = addCatFor; setLines((ls) => ls.map((l, j) => (j === k ? blankLine(c.id) : l))); setAddCatFor(null) }} />}
      <div className="row rbar"><button className="btn" onClick={() => setLines([...lines, blankLine(cats[0]?.id)])}><Icon name="plus" />Add Row</button></div>

      <div className="pgrid2">
        <div className="card pbox">
          <h3 style={{ margin: '0 0 10px', fontSize: 16 }}>Payment Details</h3>
          <div style={{ display: 'flex', gap: 24, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}><label className="pl first">Total Paid ₹</label><input className="pin" type="number" min="0" placeholder="0" value={paid} onChange={(e) => setPaid(e.target.value)} /></div>
            <div><span className="muted">Balance Amount</span><div className="pbig" style={{ color: 'var(--bad)' }}>{formatRupees(balance)}</div></div>
          </div>
          <label className="pl">Notes</label>
          <textarea className="pin" rows={2} placeholder="Notes here…" style={{ height: 'auto', padding: '10px 12px', resize: 'vertical' }} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="card pbox">
          <div className="psum"><span>Subtotal</span><b>{formatRupees(totals.sub)}</b></div>
          <div className="psum"><span>Expense Charge</span><input className="pin" type="number" min="0" placeholder="0" style={{ width: 110, textAlign: 'right' }} value={expense} onChange={(e) => setExpense(e.target.value)} /></div>
          <div className="ptotal"><span>Total</span><b>{formatRupees(totals.total)}</b></div>
          <div className="muted" style={{ marginTop: 8, fontSize: 12.5 }}>Total pieces: <b>{totals.pcs}</b></div>
        </div>
      </div>

      <div className="card pfoot">
        <span className="grow" />
        <button className="btn" disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="btn" disabled={busy} onClick={() => void save('draft')}>Save Draft</button>
        <button className="btn p" disabled={busy} onClick={() => void save('save')}>Save</button>
        <button className="btn p" disabled={busy} onClick={() => void save('print')}>Save & Print</button>
      </div>
    </div>
  )
}
