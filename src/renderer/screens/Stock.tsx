import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Icon } from '../components/Icon'
import { Kpi, Pills } from '../components/Parts'
import { formatRupees } from '@shared/money'
import type { MoveRow, ProductListRow, StockRow } from '@shared/catalogue'
import { ADJUST_REASONS, type AdjustReason, type ApprovalInput, type ApproverDto, type CountDto, type MoveFullRow } from '@shared/stockops'
import type { StaffPublic } from '@shared/types'
import { PIECE_STATUS_LABEL, SERIAL_MSG, type PieceHistoryDto } from '@shared/serials'
import { fmtDate, Modal, pickPhoto, useMsg, useScanFocus } from '../ui'
import { ApprovalModal } from './Billing'

type Tab = 'levels' | 'count' | 'moves'
const TABS: { k: Tab; label: string }[] = [{ k: 'levels', label: 'Stock levels' }, { k: 'count', label: 'Stock count' }, { k: 'moves', label: 'Recent moves' }]
const typeText = (t: string) => t.replace(/_/g, ' ')

export function Stock({ user }: { user: StaffPublic }) {
  const [tab, setTab] = useState<Tab>('levels')
  return (
    <>
      <div className="head"><h1>Stock</h1></div>
      <div className="panel">
        <div className="tabs" role="tablist">
          {TABS.map((t) => <button key={t.k} role="tab" aria-selected={tab === t.k} onClick={() => setTab(t.k)}>{t.label}</button>)}
        </div>
        {tab === 'levels' && <Levels user={user} />}
        {tab === 'count' && <Count user={user} />}
        {tab === 'moves' && <Moves />}
      </div>
    </>
  )
}

/* ---------- levels ---------- */

function Levels({ user }: { user: StaffPublic }) {
  const [rows, setRows] = useState<StockRow[]>([])
  const [q, setQ] = useState('')
  const [low, setLow] = useState(false)
  const [tick, setTick] = useState(0)
  const [hist, setHist] = useState<StockRow | null>(null)
  const [adj, setAdj] = useState<StockRow | null>(null)
  const [piece, setPiece] = useState<PieceHistoryDto | null>(null)
  const [pcode, setPcode] = useState('')
  const { run, setMsg, node } = useMsg()
  // the products, to show each card's colour photo (matched by name; a name used twice shows no photo)
  const [products, setProducts] = useState<Map<string, ProductListRow | null>>(new Map())
  useEffect(() => {
    void window.api.catalogue.products().then((list) => {
      const m = new Map<string, ProductListRow | null>()
      for (const p of list) m.set(p.name, m.has(p.name) ? null : p)
      setProducts(m)
    }, () => undefined)
  }, [])
  const canPhoto = user.role === 'owner' || user.role === 'manager'

  useEffect(() => { let stale = false; void run(() => window.api.stock.levels(q, low)).then((r) => { if (r && !stale) setRows(r) }); return () => { stale = true } }, [q, low, tick, run])

  async function lookup() {
    const text = pcode
    setPcode('')
    const p = await run(() => window.api.stock.pieceHistory(text))
    if (p) setPiece(p)
  }

  return (
    <>
      {node}
      <div className="kpis">
        <Kpi label="Stock value (at cost)" value={rows.reduce((a, r) => a + r.costValue, 0)} format={formatRupees} note={`${rows.length} variants`} />
        <Kpi label="Pieces in stock" value={rows.reduce((a, r) => a + Math.max(0, r.qty), 0)} format={(n) => n.toLocaleString('en-IN')} note={`${groupStock(rows).length} items`} />
        <Kpi label="Low-stock variants" value={rows.filter((r) => r.qty > 0 && r.qty <= r.minStock).length} format={String} note="Reorder soon" tone="bad" />
        <Kpi label="Out of stock" value={rows.filter((r) => r.qty <= 0).length} format={String} note="Variants at zero" tone="bad" />
      </div>
      <div className="row" style={{ alignItems: 'center' }}>
        <label className="search" style={{ minWidth: 260 }}><Icon name="srch" /><input id="stq" aria-label="Search" placeholder="Search item or barcode…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <Pills label="Show" value={low ? 'low' : 'all'} options={[['all', 'All'], ['low', 'Low stock']] as const} onChange={(v) => setLow(v === 'low')} />
        <span className="grow" />
        <label className="search" style={{ minWidth: 260 }} title="Look up a piece: scan its sticker"><Icon name="scan" />
          <input id="stp" autoComplete="off" aria-label="Look up a piece (scan its sticker)" placeholder="Look up a piece: scan its sticker" value={pcode} onChange={(e) => setPcode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && pcode.trim()) { e.preventDefault(); void lookup() } }} /></label>
      </div>
      {rows.length ? (
        <div className="sgrid">
          {groupStock(rows).map((g, k) => <StockCard key={g.key} g={g} i={Math.min(k, 10)} product={products.get(g.name) ?? undefined} canPhoto={canPhoto} onMsg={setMsg} onHistory={setHist} onAdjust={setAdj} />)}
        </div>
      ) : <div className="empty">{low ? 'Nothing is low. Good.' : 'No items yet.'}</div>}
      {hist && <HistoryModal row={hist} onClose={() => setHist(null)} />}
      {piece && <PieceModal p={piece} onClose={() => setPiece(null)} />}
      {adj && <AdjustModal row={adj} user={user} onClose={() => setAdj(null)} onDone={(text) => { setAdj(null); setTick((t) => t + 1); setMsg({ ok: true, text }) }} />}
    </>
  )
}

/** Stock rows grouped per product and colour (labels are "Name · Colour · Size"), sizes in their stored order. */
interface StockGroup { key: string; name: string; colour: string; rows: (StockRow & { size: string })[] }
function groupStock(rows: StockRow[]): StockGroup[] {
  const map = new Map<string, StockGroup>()
  for (const r of rows) {
    const parts = r.label.split(' · ')
    const size = parts.length >= 3 ? parts.pop()! : ''
    const colour = parts.length >= 2 ? parts.pop()! : ''
    const name = parts.join(' · ')
    const key = name + '|' + colour
    const g = map.get(key) ?? { key, name, colour, rows: [] }
    g.rows.push({ ...r, size: size || '—' })
    map.set(key, g)
  }
  return [...map.values()]
}

/** One product and colour: total pieces, value, and a tile per size; History and Adjust act on the size picked. */
function StockCard({ g, i, product, canPhoto, onMsg, onHistory, onAdjust }: {
  g: StockGroup; i: number; product?: ProductListRow; canPhoto: boolean; onMsg: (m: { ok: boolean; text: string }) => void
  onHistory: (r: StockRow) => void; onAdjust: (r: StockRow) => void
}) {
  const [pick, setPick] = useState(0)
  const [photo, setPhoto] = useState<string | null>(null)
  const [photoTick, setPhotoTick] = useState(0)
  useEffect(() => {
    if (!product) return
    let stale = false
    void window.api.catalogue.photos(product.id).then((ph) => { if (!stale) setPhoto(ph.find((x) => x.colour === g.colour)?.dataUrl ?? null) }, () => undefined)
    return () => { stale = true }
  }, [product, g.colour, photoTick])

  /** Adds or changes this colour's photo through the product's own photo call (owner and manager). */
  async function addPhoto() {
    if (!product) return
    try {
      // the card is matched by name: check that this product really holds these items before saving
      const d = await window.api.catalogue.product(product.id)
      if (!d.variants.some((v) => v.id === g.rows[0]!.variantId)) return onMsg({ ok: false, text: 'Open Products to add this photo.' })
      const p = await pickPhoto()
      if (!p) return
      await window.api.catalogue.setColourPhoto(product.id, g.colour, p.file)
      setPhotoTick((t) => t + 1)
      onMsg({ ok: true, text: `${g.name} · ${g.colour} photo saved.` })
    } catch (e) { onMsg({ ok: false, text: e instanceof Error ? e.message : 'The photo could not be saved.' }) }
  }
  const colours = product?.colours.length ?? 0
  const sel = g.rows[Math.min(pick, g.rows.length - 1)]!
  const pcs = g.rows.reduce((a, r) => a + Math.max(0, r.qty), 0)
  return (
    <div className="card sc lift" style={{ '--i': i } as CSSProperties}>
      <div className="ph">{photo ? <img src={photo} alt="" /> : <Icon name="shirt" size={56} />}</div>
      <div className="row" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
        <div className="grow"><b>{g.name}</b><div className="muted" style={{ fontSize: 11 }}>{g.colour ? g.colour + ' · ' : ''}{pcs} pcs{g.rows.some((r) => r.tracked) ? ' · serials' : ''}</div></div>
        <b className="num">{formatRupees(g.rows.reduce((a, r) => a + r.costValue, 0))}</b>
      </div>
      {product && g.colour && (
        <div className="sws">
          <span className="cc">{colours === 1 ? '1 colour' : `${colours} colours`}</span>
          {canPhoto && <button type="button" className="autochip" onClick={() => void addPhoto()}>{photo ? 'Change photo' : '+ Add photo'}</button>}
        </div>
      )}
      <div className="mx">
        {g.rows.map((r, j) => (
          <button key={r.variantId} type="button" aria-pressed={j === pick} className={r.qty <= r.minStock ? 'lo' : undefined} title={`${r.label} · ${r.barcode}`} onClick={() => setPick(j)}>
            <small>{r.size}</small>{r.qty}
          </button>
        ))}
      </div>
      <div className="row" style={{ alignItems: 'center' }}>
        <span className="sub grow">Size {sel.size}</span>
        <button className="btn sm" onClick={() => onHistory(sel)}>History</button>
        <button className="btn sm" onClick={() => onAdjust(sel)}>Adjust</button>
      </div>
    </div>
  )
}

/** The life of one piece: bought on, sold on bill number, returned on, ... */
function PieceModal({ p, onClose }: { p: PieceHistoryDto; onClose: () => void }) {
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

function Count({ user }: { user: StaffPublic }) {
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

function Moves() {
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
