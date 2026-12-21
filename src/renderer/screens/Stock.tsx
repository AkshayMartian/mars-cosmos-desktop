import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { useChunk } from '../components/useChunk'
import { Garment } from '../components/Garment'
import { Icon } from '../components/Icon'
import { Kpi } from '../components/Parts'
import { TopTabs } from '../components/TopTabs'
import { formatRupees } from '@shared/money'
import type { MoveRow, ProductListRow, StockRow } from '@shared/catalogue'
import { ADJUST_REASONS, type AdjustReason, type ApprovalInput, type ApproverDto, type CountDto, type MoveFullRow } from '@shared/stockops'
import type { StaffPublic } from '@shared/types'
import { PIECE_STATUS_LABEL, SERIAL_MSG, type PieceHistoryDto } from '@shared/serials'
import { fmtDate, Modal, pickPhoto, useMsg, useScanFocus } from '../ui'
import { ApprovalModal } from './Billing'
import { colourOf } from '../colourDot'

const typeText = (t: string) => t.replace(/_/g, ' ')

/*
 * Stock: the stock levels. (Stock count, Recent moves and the piece look-up are kept below as StockCount, StockMoves and
 * PieceModal but are not shown on this screen.)
 */
export function Stock({ user, onStockIn, onStockOut, onSuppliers }: { user: StaffPublic; onStockIn?: () => void; onStockOut?: () => void; onSuppliers?: () => void }) {
  return <Levels user={user} onStockIn={onStockIn} onStockOut={onStockOut} onSuppliers={onSuppliers} />
}

/* ---------- levels ---------- */

type Show = 'all' | 'low' | 'out'
const isLow = (r: StockRow) => r.qty > 0 && r.qty <= r.minStock

function Levels({ user, onStockIn, onStockOut, onSuppliers }: { user: StaffPublic; onStockIn?: () => void; onStockOut?: () => void; onSuppliers?: () => void }) {
  const [rows, setRows] = useState<StockRow[]>([])
  const [q, setQ] = useState('')
  const [show, setShow] = useState<Show>('all')
  const [tick, setTick] = useState(0)
  const [hist, setHist] = useState<StockRow | null>(null)
  const [adj, setAdj] = useState<StockRow | null>(null)
  const [zoom, setZoom] = useState<{ src: string; title: string } | null>(null) // a photo opened full size
  /** undefined = still being worked out: the boxes wait for it, so the first number shown is the final one */
  const [atPrice, setAtPrice] = useState<number | null | undefined>(undefined)
  const [loaded, setLoaded] = useState(false)
  const { run, setMsg, node } = useMsg()
  // the products, for each card's price, colours and photos (matched by name; a name used twice shows none)
  const [products, setProducts] = useState<Map<string, ProductListRow | null>>(new Map())
  useEffect(() => {
    void window.api.catalogue.products().then((list) => {
      const m = new Map<string, ProductListRow | null>()
      for (const p of list) m.set(p.name, m.has(p.name) ? null : p)
      setProducts(m)
    }, () => undefined)
  }, [])
  const owner = user.role === 'owner' || user.role === 'manager'
  // stock value at selling price: the Stock value report (owner and manager); others see it at cost
  useEffect(() => {
    if (!owner) return
    void window.api.reports.get('stock', 'today').then((r) => { const v = r.kpis.find((k) => k.label === 'Value at MRP')?.value; setAtPrice(typeof v === 'number' ? v : null) }, () => setAtPrice(null))
  }, [owner, tick])

  useEffect(() => { let stale = false; void run(() => window.api.stock.levels(q, false)).then((r) => { if (r && !stale) setRows(r); if (!stale) setLoaded(true) }); return () => { stale = true } }, [q, tick, run])

  const groups = groupStock(rows)
  const shown = groups.filter((g) => show === 'all' || g.rows.some((r) => (show === 'low' ? isLow(r) : r.qty <= 0)))
  const { shown: drawn, more } = useChunk(shown, `${q}|${show}`)

  return (
    <>
      {node}
      <div className="kpis">
        {!loaded || (owner && atPrice === undefined)
          ? ['Stock value', 'Pieces in stock', 'Low-stock variants', 'Out of stock'].map((l) => <div key={l} className="kpi"><small>{l}</small><div className="v">…</div><div className="d">&nbsp;</div></div>)
          : <>
            {typeof atPrice === 'number'
              ? <Kpi label="Stock value (at price)" value={atPrice} format={formatRupees} note={`${rows.length} variants`} />
              : <Kpi label="Stock value (at cost)" value={rows.reduce((a, r) => a + r.costValue, 0)} format={formatRupees} note={`${rows.length} variants`} />}
            <Kpi label="Pieces in stock" value={rows.reduce((a, r) => a + Math.max(0, r.qty), 0)} format={(n) => n.toLocaleString('en-IN')} note={`${groups.length} items`} />
            <Kpi label="Low-stock variants" value={rows.filter(isLow).length} format={String} note="Reorder soon" tone="bad" />
            <Kpi label="Out of stock" value={rows.filter((r) => r.qty <= 0).length} format={String} note="Variants at zero" tone="bad" />
          </>}
      </div>
      <div className="row stbar">
        <label className="search" style={{ minWidth: 260 }}><Icon name="srch" /><input id="stq" aria-label="Search" placeholder="Search item or barcode…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <TopTabs label="Show" value={show} options={[['all', 'All'], ['low', 'Low stock'], ['out', 'Out']] as const} onChange={setShow} />
        <span className="grow" />
        {onSuppliers && <button className="btn p" onClick={onSuppliers}><Icon name="truck" />Suppliers</button>}
        {onStockOut && <button className="btn p" onClick={onStockOut}><Icon name="boxOut" />Purchase out</button>}
        {onStockIn && <button className="btn p" onClick={onStockIn}><Icon name="plus" />Purchase</button>}
      </div>
      {shown.length ? (
        <div className="sgrid">
          {drawn.map((g, k) => <StockCard key={g.name} g={g} i={Math.min(k % 40, 10)} product={products.get(g.name) ?? undefined} canPhoto={owner} onMsg={setMsg} onHistory={setHist} onAdjust={setAdj} onZoom={setZoom} />)}
          {more}
        </div>
      ) : <div className="empty">{show === 'low' ? 'Nothing is low. Good.' : show === 'out' ? 'Nothing is out of stock.' : 'No items yet.'}</div>}
      {zoom && (
        <Modal title={zoom.title} wide onClose={() => setZoom(null)}>
          <img className="zoomph" src={zoom.src} alt={zoom.title} />
        </Modal>
      )}
      {hist && <HistoryModal row={hist} onClose={() => setHist(null)} />}
      {adj && <AdjustModal row={adj} user={user} onClose={() => setAdj(null)} onDone={(text) => { setAdj(null); setTick((t) => t + 1); setMsg({ ok: true, text }) }} />}
    </>
  )
}

/** Stock rows grouped per product (labels are "Name · Colour · Size"), then per colour, sizes in their stored order. */
type SizeRow = StockRow & { size: string }
interface StockGroup { name: string; colours: string[]; byColour: Map<string, SizeRow[]>; rows: SizeRow[] }
function groupStock(rows: StockRow[]): StockGroup[] {
  const map = new Map<string, StockGroup>()
  for (const r of rows) {
    const parts = r.label.split(' · ')
    const size = parts.length >= 3 ? parts.pop()! : ''
    const colour = parts.length >= 2 ? parts.pop()! : ''
    const name = parts.join(' · ')
    const g: StockGroup = map.get(name) ?? { name, colours: [], byColour: new Map<string, SizeRow[]>(), rows: [] }
    const row = { ...r, size: size || '—' }
    if (!g.byColour.has(colour)) { g.byColour.set(colour, []); g.colours.push(colour) }
    g.byColour.get(colour)!.push(row)
    g.rows.push(row)
    map.set(name, g)
  }
  return [...map.values()]
}

/**
 * One product: the photo of the chosen colour, price, pieces, a dot per colour, and a tile per size of that colour.
 * A click on a size shows History and Adjust for it.
 */
function StockCard({ g, i, product, canPhoto, onMsg, onHistory, onAdjust, onZoom }: {
  g: StockGroup; i: number; product?: ProductListRow; canPhoto: boolean; onMsg: (m: { ok: boolean; text: string }) => void
  onHistory: (r: StockRow) => void; onAdjust: (r: StockRow) => void
  onZoom: (photo: { src: string; title: string }) => void
}) {
  const [colour, setColour] = useState(g.colours[0] ?? '')
  const [pick, setPick] = useState<string | null>(null) // variant id of the size picked
  const [photos, setPhotos] = useState<Record<string, string>>({})
  const [photoTick, setPhotoTick] = useState(0)
  useEffect(() => {
    if (!product) return
    let stale = false
    void window.api.catalogue.photos(product.id).then((ph) => { if (!stale) setPhotos(Object.fromEntries(ph.filter((x) => x.dataUrl).map((x) => [x.colour, x.dataUrl!]))) }, () => undefined)
    return () => { stale = true }
  }, [product, photoTick])

  const sizes = g.byColour.get(colour) ?? g.rows
  const sel = sizes.find((r) => r.variantId === pick) ?? null
  const photo = photos[colour] ?? null

  /** Adds or changes the chosen colour's photo through the product's own photo call (owner and manager). */
  async function addPhoto() {
    if (!product || !colour) return
    try {
      // the card is matched by name: check that this product really holds these items before saving
      const d = await window.api.catalogue.product(product.id)
      if (!d.variants.some((v) => v.id === sizes[0]!.variantId)) return onMsg({ ok: false, text: 'Open Products to add this photo.' })
      const p = await pickPhoto()
      if (!p) return
      await window.api.catalogue.setColourPhoto(product.id, colour, p.file)
      setPhotoTick((t) => t + 1)
      onMsg({ ok: true, text: `${g.name} · ${colour} photo saved.` })
    } catch (e) { onMsg({ ok: false, text: e instanceof Error ? e.message : 'The photo could not be saved.' }) }
  }
  const pcs = g.rows.reduce((a, r) => a + Math.max(0, r.qty), 0)
  const n = g.colours.filter(Boolean).length
  return (
    <div className="card sc lift" style={{ '--i': i } as CSSProperties}>
      <div className="ph">{photo
        ? <button type="button" className="phzoom" title="Show full photo" aria-label={`Show full photo of ${g.name}`} onClick={() => onZoom({ src: photo, title: colour ? `${g.name} · ${colour}` : g.name })}><img src={photo} alt="" /></button>
        : <Garment kind={product?.categoryIcon} colour={colour} size={96} />}</div>
      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div className="grow"><b className="scn">{g.name}</b><div className="muted" style={{ fontSize: 12 }}>{sizes[0]?.barcode && g.rows.length === 1 ? sizes[0].barcode + ' · ' : ''}{pcs} pcs{g.rows.some((r) => r.tracked) ? ' · serials' : ''}</div></div>
        <b className="num">{product ? formatRupees(product.mrp) : formatRupees(g.rows.reduce((a, r) => a + r.costValue, 0))}</b>
      </div>
      {n > 0 && (
        <div className="sws">
          {g.colours.map((c) => <button key={c} type="button" title={c} aria-label={c} aria-pressed={c === colour} style={{ background: colourOf(c) }} onClick={() => { setColour(c); setPick(null) }} />)}
          <span className="cc">{n === 1 ? '1 colour' : `${n} colours`}</span>
          {canPhoto && product && colour && <button type="button" className="autochip" onClick={() => void addPhoto()}>{photo ? 'Change photo' : '+ Add photo'}</button>}
        </div>
      )}
      <div className="mx" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(sizes.length, 1), 4)},1fr)` }}>
        {sizes.map((r) => (
          <button key={r.variantId} type="button" aria-pressed={r.variantId === pick} className={r.qty <= r.minStock ? 'lo' : undefined} title={`${r.label} · ${r.barcode}`} onClick={() => setPick(r.variantId === pick ? null : r.variantId)}>
            <small>{r.size}</small>{r.qty}
          </button>
        ))}
      </div>
      {sel && (
        <div className="row" style={{ alignItems: 'center' }}>
          <span className="sub grow" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{colour ? `${colour} · ` : ''}Size {sel.size}</span>
          <button className="btn sm" onClick={() => onHistory(sel)}>History</button>
          <button className="btn sm" onClick={() => onAdjust(sel)}>Adjust</button>
        </div>
      )}
    </div>
  )
}

/** The life of one piece: bought on, sold on bill number, returned on, ... */
export function PieceModal({ p, onClose }: { p: PieceHistoryDto; onClose: () => void }) {
  return (
    <Modal title={`${p.label} · No. ${p.serial}`} wide onClose={onClose}>
      <div className="sub">Status: <b>{PIECE_STATUS_LABEL[p.status]}</b>{p.bill ? <> · on bill <span className="mono">{p.bill}</span></> : null}</div>
      <div className="tw"><table>
        <thead><tr><th>When</th><th>What happened</th><th>Ref</th><th>By</th></tr></thead>
        <tbody>{p.events.map((e, i) => <tr key={i}><td>{fmtDate(e.at)}</td><td>{e.event}</td><td className="mono">{e.ref ?? ''}</td><td>{e.staff ?? ''}</td></tr>)}</tbody>
      </table></div>
      <div className="mfoot"><button className="btn p" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

function HistoryModal({ row, onClose }: { row: StockRow; onClose: () => void }) {
  const [moves, setMoves] = useState<MoveRow[] | null>(null)
  useEffect(() => { void window.api.stock.history(row.variantId).then(setMoves, () => setMoves([])) }, [row.variantId])
  return (
    <Modal title={row.label} wide onClose={onClose}>
      <div className="sub">In stock now: <b>{row.qty}</b></div>
      {moves?.length ? (
        <div className="tw" style={{ maxHeight: '50vh', overflowY: 'auto' }}>
          <table>
            <thead><tr><th>When</th><th>Type</th><th className="r">Qty</th><th>Ref / reason</th><th>By</th></tr></thead>
            <tbody>{moves.map((m, i) => <tr key={i}><td>{fmtDate(m.at)}</td><td>{typeText(m.type)}</td><td className="r num">{m.qty > 0 ? '+' : ''}{m.qty}</td><td>{[m.ref, m.reason].filter(Boolean).join(' ')}</td><td>{m.staff ?? ''}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <div className="empty">{moves ? 'No movements.' : 'Loading…'}</div>}
      <div className="mfoot"><button className="btn p" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

function AdjustModal({ row, user, onClose, onDone }: { row: StockRow; user: StaffPublic; onClose: () => void; onDone: (text: string) => void }) {
  const [change, setChange] = useState('-1')
  const [serials, setSerials] = useState<string[]>([]) // items with serial numbers: the exact pieces
  const [mode, setMode] = useState<'remove' | 'add'>('remove')
  const [scanCode, setScanCode] = useState('')
  const [reason, setReason] = useState<AdjustReason>('damaged')
  const [asking, setAsking] = useState(false)
  const [approvers, setApprovers] = useState<ApproverDto[]>([])
  const { msg, run, setMsg, node } = useMsg()
  useEffect(() => { if (user.role === 'store') void window.api.stock.approvers().then(setApprovers, () => undefined) }, [user.role])

  async function submit(approval?: ApprovalInput) {
    const n = row.tracked && mode === 'remove' ? -serials.length : Number(change)
    const r = await run(() => window.api.stock.adjust({ variantId: row.variantId, change: row.tracked && mode === 'add' && serials.length ? serials.length : n, reason, approval, ...(row.tracked && serials.length ? { serials } : {}) }))
    if (r) onDone(`Stock adjusted. ${row.label} is now ${r.stock}.${r.newSerials?.length ? ` New serial numbers ${r.newSerials.join(', ')}: print their stickers.` : ''}`)
  }

  async function scanPiece() {
    const text = scanCode
    setScanCode('')
    const p = await run(() => window.api.stock.scanPiece(text, serials.map((serial) => ({ variantId: row.variantId, serial })), mode === 'remove' ? 'free' : 'gone'))
    if (p === undefined) return
    if (!p) return setMsg({ ok: false, text: SERIAL_MSG.noSerial })
    if (p.variant.id !== row.variantId) return setMsg({ ok: false, text: 'That piece is a different item.' })
    setMsg(null); setSerials((s) => [...s, p.serial])
  }
  function save() {
    setMsg(null)
    if (row.tracked && mode === 'remove' && !serials.length) return setMsg({ ok: false, text: 'Scan the pieces that are removed.' })
    if (user.role === 'store') setAsking(true)
    else void submit()
  }

  if (asking) {
    return <ApprovalModal reasons={['Stock adjustment needs a manager or owner.']} approvers={approvers} error={msg && !msg.ok ? msg.text : undefined}
      onCancel={() => { setAsking(false); setMsg(null) }} onApprove={(a) => void submit(a)} />
  }
  return (
    <Modal title="Adjust stock" onClose={onClose}>
      <div>{row.label} · in stock <b>{row.qty}</b></div>
      {node}
      {row.tracked && (
        <>
          <div className="f"><label htmlFor="aj-m">This item uses serial numbers</label>
            <select id="aj-m" value={mode} onChange={(e) => { setMode(e.target.value as 'remove' | 'add'); setSerials([]); setMsg(null) }}>
              <option value="remove">Remove pieces (scan their stickers)</option>
              <option value="add">Add pieces (new serial numbers, or scan lost / damaged ones found again)</option>
            </select></div>
          <div className="f"><label htmlFor="aj-s">Scan a piece</label>
            <input id="aj-s" autoFocus autoComplete="off" value={scanCode} onChange={(e) => setScanCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && scanCode.trim()) { e.preventDefault(); void scanPiece() } }} /></div>
          {serials.length > 0 && <div className="sub mono">Serial {serials.join(', ')} <button className="btn sm" onClick={() => setSerials([])}>Clear</button></div>}
        </>
      )}
      <div className="row">
        {(!row.tracked || (mode === 'add' && !serials.length)) && <div className="f"><label htmlFor="aj-q">{row.tracked ? 'How many new pieces' : 'Change (+ or −)'}</label><input id="aj-q" type="number" autoFocus={!row.tracked} value={change} onChange={(e) => setChange(e.target.value)} /></div>}
        <div className="f"><label htmlFor="aj-r">Reason</label>
          <select id="aj-r" value={reason} onChange={(e) => setReason(e.target.value as AdjustReason)}>{ADJUST_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select>
        </div>
      </div>
      <div className="mfoot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn p" onClick={save}>Save adjustment</button></div>
    </Modal>
  )
}

/* ---------- stock count ---------- */

export function StockCount({ user }: { user: StaffPublic }) {
  const [count, setCount] = useState<CountDto | null | undefined>(undefined)
  const [code, setCode] = useState('')
  const [asking, setAsking] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [approvers, setApprovers] = useState<ApproverDto[]>([])
  const scan = useRef<HTMLInputElement>(null)
  useScanFocus(scan)
  const { msg, run, attempt, setMsg, node } = useMsg()

  const load = useCallback(() => run(() => window.api.count.get()).then((c) => setCount(c ?? null)), [run])
  useEffect(() => { void load(); if (user.role === 'store') void window.api.stock.approvers().then(setApprovers, () => undefined) }, [load, user.role])

  async function start() { const c = await run(() => window.api.count.start()); if (c) setCount(c) }

  async function scanEnter() {
    const text = code
    setCode('')
    const r = await run(() => window.api.count.scan(text))
    if (r) {
      setCount((c) => c && { ...c, lines: c.lines.map((l) => (l.variantId === r.variantId ? { ...l, counted: r.counted } : l)) })
      if (count?.lines.find((l) => l.variantId === r.variantId)?.tracked) void load() // the list of missing serials changed
    }
    scan.current?.focus()
  }

  async function setCounted(variantId: string, value: string) {
    const n = value === '' ? 0 : Number(value)
    if (await attempt(() => window.api.count.set(variantId, n))) setCount((c) => c && { ...c, lines: c.lines.map((l) => (l.variantId === variantId ? { ...l, counted: n } : l)) })
  }

  async function approve(approval?: ApprovalInput) {
    const r = await run(() => window.api.count.approve(approval))
    if (!r) return
    setAsking(false); setCount(null)
    setMsg({ ok: true, text: `Count approved: ${r.adjusted} item${r.adjusted === 1 ? '' : 's'} adjusted.` })
  }

  async function discard() {
    setConfirmDiscard(false)
    if (await attempt(() => window.api.count.discard())) { setCount(null); setMsg({ ok: true, text: 'Count discarded. Stock was not changed.' }) }
  }

  if (count === undefined) return <>{node}</>
  if (count === null) {
    return (
      <>
        {node}
        <div className="empty">Count the shelf when the shop is closed. Start a count, scan every piece, then approve the differences.<br /><br />
          <button className="btn p" onClick={() => void start()}>Start stock count</button></div>
      </>
    )
  }

  const diffs = count.lines.filter((l) => l.counted !== l.system)
  const scanned = count.lines.reduce((a, l) => a + l.counted, 0)
  const shown = count.lines.filter((l) => l.counted > 0).concat(count.lines.filter((l) => l.counted === 0 && l.system > 0).slice(0, 8))
  const missingSerials = count.lines.filter((l) => l.tracked && l.missing?.length)

  return (
    <>
      {node}
      {asking && <ApprovalModal reasons={['Approving a stock count changes stock.']} approvers={approvers} error={msg && !msg.ok ? msg.text : undefined}
        onCancel={() => { setAsking(false); setMsg(null) }} onApprove={(a) => void approve(a)} />}
      {confirmDiscard && (
        <Modal title="Discard this count?" onClose={() => setConfirmDiscard(false)}>
          <p style={{ margin: 0 }}>The pieces you have scanned are forgotten. Stock is not changed.</p>
          <div className="mfoot"><button className="btn" onClick={() => setConfirmDiscard(false)}>Keep counting</button><button className="btn danger" onClick={() => void discard()}>Discard</button></div>
        </Modal>
      )}
      <div className="f">
        <label htmlFor="cq">Scan each piece on the shelf</label>
        <input id="cq" ref={scan} onFocus={(e) => e.target.select()} className="big" autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && code.trim()) { e.preventDefault(); void scanEnter() } }} />
      </div>
      <div className="hint">{scanned} pieces scanned · {diffs.length} items differ from the system.</div>
      <div className="tw">
        <table>
          <thead><tr><th>Item</th><th className="r">System</th><th>Counted</th><th className="r">Difference</th></tr></thead>
          <tbody>
            {shown.map((l) => {
              const d = l.counted - l.system
              return (
                <tr key={l.variantId}>
                  <td>{l.label}</td><td className="r num">{l.system}</td>
                  <td>{l.tracked
                    ? <span className="num" title="Counted by scanning each piece">{l.counted}</span>
                    : <input type="number" min="0" aria-label={`Counted ${l.label}`} defaultValue={l.counted} key={l.counted} onBlur={(e) => Number(e.target.value || 0) !== l.counted && void setCounted(l.variantId, e.target.value)} />}</td>
                  <td className="r num">{d ? <span className={`chip ${d < 0 ? 'bad' : 'warn'}`}>{d > 0 ? '+' : ''}{d}</span> : '0'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="hint">Showing scanned items and some not yet scanned. Items never scanned count as 0 when you approve.</div>
      {missingSerials.length > 0 && (
        <div className="panel" style={{ background: 'var(--sunk)', border: 0 }} aria-label="Missing pieces">
          <b>Not scanned yet (by serial number)</b>
          {missingSerials.map((l) => <div key={l.variantId} className="sub">{l.label}: <span className="mono">{l.missing!.length > 40 ? `${l.missing!.slice(0, 40).join(', ')} … and ${l.missing!.length - 40} more` : l.missing!.join(', ')}</span></div>)}
          <div className="hint">Pieces still on this list when you approve are marked lost.</div>
        </div>
      )}
      <div className="row">
        <button className="btn danger" onClick={() => setConfirmDiscard(true)}>Discard count</button>
        <button className="btn p" onClick={() => (user.role === 'store' ? setAsking(true) : void approve())}>Approve {diffs.length} adjustment{diffs.length === 1 ? '' : 's'}</button>
      </div>
    </>
  )
}

/* ---------- recent moves ---------- */

export function StockMoves() {
  const [rows, setRows] = useState<MoveFullRow[] | null>(null)
  const { run, node } = useMsg()
  useEffect(() => { void run(() => window.api.stock.moves()).then((r) => r && setRows(r)) }, [run])
  return (
    <>
      {node}
      {rows?.length ? (
        <div className="tw">
          <table>
            <thead><tr><th>When</th><th>Item</th><th>Type</th><th className="r">Qty</th><th>Ref</th><th>By</th></tr></thead>
            <tbody>{rows.map((m, i) => <tr key={i}><td>{fmtDate(m.at)}</td><td>{m.label}</td><td>{typeText(m.type)}</td><td className="r num">{m.qty > 0 ? '+' : ''}{m.qty}</td><td className="mono">{m.ref ?? ''}</td><td>{m.staff ?? ''}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <div className="empty">{rows ? 'No stock movements yet.' : 'Loading…'}</div>}
    </>
  )
}
