import { autoPrintOn } from '../autoPrint'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { type CalcLine, calc } from '@shared/calc'
import { coinPaise, maxCoinsFor } from '@shared/coins'
import { cleanAmountInput, formatRupees, toPaise, offerText } from '@shared/money'
import { sizesText, type CustomerListRow } from '@shared/customers'
import { receiptText /* WHATSAPP-FUTURE: , whatsappText */ } from '@shared/receipt'
import type { BillDto, BillingContext, BillLineInput, CustomerDto, HeldBillDto, PayMode, SellableVariant } from '@shared/billing'
import type { CreditNoteDto } from '@shared/returns'
import type { AltContext, AltJobDto } from '@shared/alterations'
import { AltBasics, altFormError, billAlteration, emptyAltForm, TagModal, type AltForm } from './AlterationForm'
import type { StaffPublic } from '@shared/types'
import { CustomerForm } from './Customers'
import { CustomerBox } from '../CustomerBox'
import { removeScannedPiece } from '@shared/serials'
import { /* WHATSAPP-FUTURE: cleanMobile, */ isIndianMobile } from '@shared/mobile'
import { fmtDate, Modal, useMsg, useScanFocus } from '../ui'
import { BrowseItems, Categories } from './BrowseItems'
import { Icon, type IconName } from '../components/Icon'
import { Avatar, Thumb } from '../components/Parts'

/**
 * One row of the bill. An item with serial numbers keeps the serial of every piece (qty = how many, never typed):
 * all single pieces of a variant share one row, and a bunch (pieces packed at Add product / Stock in, one barcode) is its own row.
 */
interface CartLine { key: string; v: SellableVariant; qty: number; disc: string; serials?: string[]; bunch?: string }
let lineSeq = 0
const newKey = (): string => 'l' + ++lineSeq
const lineInput = (l: CartLine, disc: number): BillLineInput => ({ variantId: l.v.id, qty: l.qty, disc, ...(l.serials ? { serials: l.serials } : {}), ...(l.bunch ? { bunch: l.bunch } : {}) })
/** A tailoring job asked for on a cart line (made when the bill is saved). */
interface AltDraft { form: AltForm; mode: 'bill' | 'pickup' }
type Dlg =
  | { t: 'pay' }
  | { t: 'approval'; reasons: string[]; error?: string }
  | { t: 'held' }
  | { t: 'disc' }
  | { t: 'cust' }
  | { t: 'customer' }
  | { t: 'alt'; variantId: string }
  | { t: 'line'; key: string }
  | { t: 'receipt'; bill: BillDto }
  | null

/** Tell the top bar ("My sales today") that a bill was saved. */
const announceSale = () => window.dispatchEvent(new Event('mars:sale-saved'))

/**
 * The bill being made survives a trip to another menu: kept here (in memory, for this user only) when the Billing screen closes
 * and put back when it opens again. Saving or clearing the bill empties it; a restart of the app forgets it (use Hold for that).
 */
interface Draft { userId: string; cart: CartLine[]; mobile: string; customer: CustomerDto | null; billDisc: string; coinsUse: string; salesBy: string; alts: Record<string, AltDraft> }
let draft: Draft | null = null

/** intent 'cust:<mobile>' (Customers → Start bill): starts with that customer. */
export function Billing({ user, intent }: { user: StaffPublic; intent?: string }) {
  const saved = draft && draft.userId === user.id ? draft : null
  const [ctx, setCtx] = useState<BillingContext | null>(null)
  const [cart, setCart] = useState<CartLine[]>(saved?.cart ?? [])
  const [q, setQ] = useState('')
  const [results, setResults] = useState<SellableVariant[]>([])
  const [mobile, setMobile] = useState(saved?.mobile ?? '')
  const [mobRes, setMobRes] = useState<CustomerListRow[]>([])
  const [customer, setCustomer] = useState<CustomerDto | null>(saved?.customer ?? null)
  const [miss, setMiss] = useState(false)
  const [nameQ, setNameQ] = useState('')
  const [nameRes, setNameRes] = useState<CustomerListRow[]>([])
  const [billDisc, setBillDisc] = useState(saved?.billDisc ?? '')
  /** Bill discount typed as a flat ₹ amount or as a % of the bill (after item discounts). */
  const [discMode, setDiscMode] = useState<'flat' | 'pct'>('flat')
  const [discPct, setDiscPct] = useState('')
  const [coinsUse, setCoinsUse] = useState(saved?.coinsUse ?? '')
  const [skipOpen, setSkipOpen] = useState(false) // "Not now" on the Start the day prompt
  const [salesBy, setSalesBy] = useState(saved?.salesBy ?? '')
  const [dlg, setDlg] = useState<Dlg>(null)
  /** Scan to remove: while on, a scanned sticker takes that one piece off the bill instead of adding it. */
  const [scanMode, setScanMode] = useState<'normal' | 'add' | 'remove'>('normal')
  const removing = scanMode === 'remove'
  const pickMode = (m: 'normal' | 'add' | 'remove') => { setScanMode(m); setMsg(null); scanRef.current?.focus() }
  const [heldCount, setHeldCount] = useState(0)
  const [cat, setCat] = useState('') // Browse items: category
  /** The mode the Payment dialog starts with. */
  const payFirst: PayMode = 'cash' // the payment window opens on Cash; the mode is chosen there
  const [notes, setNotes] = useState<CreditNoteDto[]>([])
  const [altCtx, setAltCtx] = useState<AltContext | null>(null)
  const [alts, setAlts] = useState<Record<string, AltDraft>>(saved?.alts ?? {})
  // a bill brought back from another menu: today's price and stock for each item (removed if no longer sold)
  useEffect(() => {
    if (!saved?.cart.length) return
    void window.api.billing.variants(saved.cart.map((l) => l.v.id)).then((items) => {
      const byId = new Map(items.map((v) => [v.id, v]))
      setCart((c) => c.filter((l) => byId.has(l.v.id)).map((l) => ({ ...l, v: byId.get(l.v.id)! })))
    }, () => undefined)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const approval = useRef<{ staffId: string; pin: string } | undefined>(undefined)
  const scanRef = useRef<HTMLInputElement>(null)
  useScanFocus(scanRef)
  const mobileRef = useRef<HTMLInputElement>(null)
  const { msg, run, attempt, setMsg, node } = useMsg()
  // typing a name lists the matching customers under the box
  useEffect(() => {
    const t = nameQ.trim()
    if (!t) { setNameRes([]); return }
    let stale = false
    const h = window.setTimeout(() => { void window.api.customers.list(t).then((r) => { if (!stale) setNameRes(r.slice(0, 6)) }, () => undefined) }, 180)
    return () => { stale = true; window.clearTimeout(h) }
  }, [nameQ])

  // typing part of a mobile number (3 to 9 digits) lists the customers whose number matches
  useEffect(() => {
    if (customer || mobile.length < 3 || mobile.length >= 10) { setMobRes([]); return }
    let stale = false
    const h = window.setTimeout(() => { void window.api.customers.list(mobile).then((r) => { if (!stale) setMobRes(r.slice(0, 6)) }, () => undefined) }, 180)
    return () => { stale = true; window.clearTimeout(h) }
  }, [mobile, customer])

  const loadCtx = useCallback(() => run(() => window.api.billing.context()).then((c) => c && setCtx(c)), [run])
  const loadHeld = useCallback(() => window.api.billing.held().then((h) => setHeldCount(h.length), () => undefined), [])
  useEffect(() => { void loadCtx(); void loadHeld() }, [loadCtx, loadHeld])
  // The salesperson is the person logged in, unless the cashier picks someone else.
  useEffect(() => { if (ctx && !salesBy) setSalesBy(ctx.meId) }, [ctx, salesBy])

  useEffect(() => { void window.api.alterations.context().then(setAltCtx, () => undefined) }, [])
  // Customers → Start bill: that customer on the bill
  useEffect(() => { if (intent?.startsWith('cust:')) { const m = intent.slice(5); setMobile(m); void findCustomer(m) } }, [intent]) // eslint-disable-line react-hooks/exhaustive-deps

  // credit notes the customer can still spend (a note stops working after its expiry date)
  useEffect(() => {
    if (!customer) return setNotes([])
    let stale = false
    void window.api.returns.creditNotes(customer.id).then((n) => { if (!stale) setNotes(n) }, () => setNotes([]))
    return () => { stale = true }
  }, [customer])

  // live search while typing (Enter does its own lookup so a fast scanner never races this)
  useEffect(() => {
    if (!q.trim()) return setResults([])
    let stale = false
    void window.api.billing.search(q).then((r) => { if (!stale) setResults(r) }, () => undefined)
    return () => { stale = true }
  }, [q])

  // Photo of the colour that was scanned, loaded once per item on the bill (null = that colour has no photo).
  const [photos, setPhotos] = useState<Record<string, string | null>>({})
  const asked = useRef(new Set<string>())
  useEffect(() => {
    for (const l of cart) {
      const id = l.v.id
      if (asked.current.has(id)) continue
      asked.current.add(id)
      void window.api.billing.photo(id).then((p) => setPhotos((x) => ({ ...x, [id]: p })), () => setPhotos((x) => ({ ...x, [id]: null })))
    }
  }, [cart])

  const scheme = ctx?.gstScheme ?? 'regular'
  // alteration charges added to this bill are service lines after the items (GST % from the Alterations rules)
  const charges = useMemo(() => cart.filter((l, i) => cart.findIndex((x) => x.v.id === l.v.id) === i && alts[l.v.id] && alts[l.v.id]!.mode === 'bill' && toPaise(alts[l.v.id]!.form.charge) > 0).map((l) => ({ v: l.v, price: toPaise(alts[l.v.id]!.form.charge) })), [cart, alts])
  const calcLines = useMemo(() => [
    ...cart.map((l) => ({ variantId: l.v.id, qty: l.qty, price: l.v.price, disc: toPaise(l.disc), gst: l.v.gst })),
    ...charges.map((c) => ({ variantId: '__alt' + c.v.id, qty: 1, price: c.price, gst: { mode: 'fixed' as const, rate: altCtx?.cfg.rate ?? 18 } }))
  ], [cart, charges, altCtx])
  // the bill discount in paise: as typed (flat), or the % of what the bill is worth after item discounts
  const net0 = useMemo(() => { const b = calc(scheme, calcLines, 0); return b.subtotal - b.lineDisc }, [scheme, calcLines])
  const discPaise = discMode === 'pct' ? Math.round((net0 * Math.min(100, Number(discPct) || 0)) / 100) : toPaise(billDisc)
  const base = useMemo(() => calc(scheme, calcLines, discPaise), [scheme, calcLines, discPaise])
  // Coins: no more than the balance and the shop's max % of the bill; the box follows the cart if the bill shrinks.
  const coinCfg = ctx?.coins
  const maxCoins = coinCfg && customer ? maxCoinsFor(base.grand, customer.coins, coinCfg) : 0
  const coinsN = Math.min(Math.max(0, Math.floor(Number(coinsUse) || 0)), maxCoins)
  const totals = useMemo(
    () => (coinsN > 0 && coinCfg ? calc(scheme, calcLines, discPaise, coinsN * coinPaise(coinCfg)) : base),
    [scheme, calcLines, discPaise, coinsN, coinCfg, base]
  )

  // keep the bill in progress for when this screen opens again (another menu, then back to Billing)
  const billDiscEff = discPaise ? String(discPaise / 100) : ''
  useEffect(() => {
    draft = cart.length || customer || mobile || billDiscEff ? { userId: user.id, cart, mobile, customer, billDisc: billDiscEff, coinsUse, salesBy, alts } : null
  }, [user.id, cart, mobile, customer, billDiscEff, coinsUse, salesBy, alts])
  /* ----- cart ----- */
  /** Nothing without stock goes on a bill, and never more than the stock. */
  async function add(v: SellableVariant, keepSearch = false) {
    const clear = () => { if (!keepSearch) { setQ(''); setResults([]) } } // a scan empties the box for the next one; a pick from the shown items keeps the search
    // an item with serial numbers scanned by its plain barcode: the next free piece goes on the bill
    if (v.tracked) {
      const p = await run(() => window.api.billing.pickPiece(v.id, piecesOnBill()))
      if (p === undefined) { clear(); scanRef.current?.focus(); return } // refused: the message is on screen
      return addPiece(p.variant, p.serial, keepSearch)
    }
    const inCart = cart.find((l) => l.v.id === v.id)?.qty ?? 0
    if (v.stock <= 0) { setMsg({ ok: false, text: `${v.label} is out of stock.` }); clear(); scanRef.current?.focus(); return }
    if (inCart + 1 > v.stock) { setMsg({ ok: false, text: `Only ${v.stock} of ${v.label} in stock.` }); clear(); scanRef.current?.focus(); return }
    setMsg(null)
    setCart((c) => (c.some((l) => l.v.id === v.id) ? c.map((l) => (l.v.id === v.id ? { ...l, qty: l.qty + 1 } : l)) : [...c, { key: newKey(), v, qty: 1, disc: '' }]))
    clear()
    scanRef.current?.focus()
  }
  /** A scanned piece joins the one row of its variant (a new row only for the first piece). Bunch rows are never added to. */
  function addPiece(v: SellableVariant, serial: string, keepSearch = false) {
    setMsg(null)
    setCart((c) => (c.some((l) => l.v.id === v.id && l.serials && !l.bunch)
      ? c.map((l) => (l.v.id === v.id && l.serials && !l.bunch ? { ...l, serials: [...l.serials, serial], qty: l.qty + 1 } : l))
      : [...c, { key: newKey(), v, qty: 1, disc: '', serials: [serial] }]))
    if (!keepSearch) { setQ(''); setResults([]) }
    scanRef.current?.focus()
  }
  const piecesOnBill = () => cart.flatMap((l) => (l.serials ?? []).map((serial) => ({ variantId: l.v.id, serial })))
  /** A scanned bunch barcode: the whole bunch goes on the bill as its own row (quantity = its pieces). */
  function addBunch(bn: { code: string; variant: SellableVariant; serials: string[] }) {
    setMsg(null)
    setCart((c) => [...c, { key: newKey(), v: bn.variant, qty: bn.serials.length, disc: '', serials: bn.serials, bunch: bn.code }])
    setQ(''); setResults([])
    scanRef.current?.focus()
  }
  function setQty(i: number, d: number) {
    const l = cart[i]
    if (!l || l.serials) return // a piece you have scanned stays: to change it, remove the whole row and scan again
    if (l.qty + d < 1) return remove(i) // − on the last piece takes the item off the bill (a scanned piece comes off with Scan to remove)
    const next = l.qty + d
    if (next > l.v.stock) return setMsg({ ok: false, text: `Only ${l.v.stock} of ${l.v.label} in stock.` })
    setMsg(null)
    setCart((c) => c.map((x, j) => (j === i ? { ...x, qty: next, disc: cleanAmountInput(x.disc, (x.v.price * next) / 100) } : x)))
  }
  // a discount is typed without a leading 0 and cannot be more than the line (or the bill) is worth
  const remove = (i: number) => {
    const id = cart[i]?.v.id
    if (id && !cart.some((l, j) => j !== i && l.v.id === id)) setAlts((a) => { const { [id]: _gone, ...rest } = a; return rest })
    setCart((c) => c.filter((_, j) => j !== i)) // all its pieces become free at once
  }

  function clearBill() {
    setCart([]); setScanMode('normal'); setAlts({}); setQ(''); setResults([]); setMobile(''); setCustomer(null); setMiss(false); setBillDisc(''); setDiscMode('flat'); setDiscPct(''); setCoinsUse(''); setSalesBy(ctx?.meId ?? '')
    approval.current = undefined
    setMsg(null)
    scanRef.current?.focus()
  }

  async function scanEnter(typed: string) {
    // the box's own value, not the last render's: a fast scanner can press Enter before React has re-rendered
    const q = typed
    if (removing) {
      const r = removeScannedPiece(cart, q)
      setQ(''); setResults([]); scanRef.current?.focus()
      if ('error' in r) return setMsg({ ok: false, text: r.error })
      if (r.rowGone && !r.lines.some((l) => l.v.id === r.variantId)) setAlts((a) => { const { [r.variantId]: _gone, ...rest } = a; return rest })
      setCart(r.lines)
      return setMsg({ ok: true, text: r.serial === q.trim() && cart.some((l) => l.bunch === r.serial) ? 'Removed the bunch' : `Removed piece ${r.serial}` })
    }
    // a sticker of a serial item (barcode + serial): the piece itself, with the rules checked in the main process
    const piece = await run(() => window.api.billing.scanPiece(q, piecesOnBill()))
    if (piece === undefined) { setQ(''); setResults([]); return } // refused: the message is on screen; empty the box for the next scan
    if (piece) return addPiece(piece.variant, piece.serial)
    // a bunch barcode (made in Add product / Stock in): all its pieces go on the bill as one row
    const bn = await run(() => window.api.billing.scanBunch(q, piecesOnBill()))
    if (bn === undefined) { setQ(''); setResults([]); return }
    if (bn) return addBunch(bn)
    const found = await run(() => window.api.billing.search(q))
    if (!found) return
    if (found.length === 1) add(found[0]!)
    else if (!found.length && q.trim()) {
      const archived = await window.api.billing.archived(q).catch(() => [] as string[])
      setMsg({
        ok: false,
        text: archived.length
          ? `No item found for "${q.trim()}". "${archived.join('", "')}" ${archived.length === 1 ? 'is' : 'are'} archived: restore it in Products → Show archived to sell it.`
          : `No item found for "${q.trim()}".`
      })
      setQ(''); setResults([]) // empty the box so the next scan is not glued onto this one
    }
  }

  function openAlt(variantId: string) {
    if (!customer) return setMsg({ ok: false, text: 'Add the customer mobile first. The tag and the ready message need it.' })
    if (!altCtx) return setMsg({ ok: false, text: 'Alterations are still loading. Try again.' })
    setMsg(null)
    setDlg({ t: 'alt', variantId })
  }

  /* ----- customer ----- */
  async function findCustomer(number = mobile): Promise<boolean> {
    const c = await run(() => window.api.customers.find(number))
    if (c === undefined) return false // error shown
    setCustomer(c); setMiss(!c)
    return !!c
  }
  const dropCustomer = () => { setCustomer(null); setMobile(''); setMiss(false); setAlts({}); setCoinsUse('') }

  /* ----- pay ----- */
  const approvalReasons = (): string[] => {
    if (!ctx || ctx.actorRole === 'owner' || ctx.actorRole === 'manager') return []
    const pct = totals.subtotal ? Math.round((totals.discount / totals.subtotal) * 100) : 0
    return pct > ctx.maxDiscountPct ? [`Discount ${pct}% is more than your limit of ${ctx.maxDiscountPct}%.`] : []
  }

  function startPay() {
    if (!cart.length || !ctx?.session) return
    setMsg(null)
    if (!customer) return setDlg({ t: 'cust' }) // no payment without a customer: ask for one first
    const reasons = approvalReasons()
    if (reasons.length && !approval.current) return setDlg({ t: 'approval', reasons })
    setDlg({ t: 'pay' })
  }

  async function saveBill(payments: { mode: PayMode; amount: number }[], creditAmount = 0, unpaid = 0) {
    // spend the notes that expire first
    let rest = creditAmount
    const creditNotes: { id: string; amount: number }[] = []
    for (const n of notes) { if (rest <= 0) break; const a = Math.min(n.balance, rest); creditNotes.push({ id: n.id, amount: a }); rest -= a }
    try {
      const bill = await window.api.billing.create({
        lines: cart.map((l) => lineInput(l, toPaise(l.disc))),
        customerId: customer?.id ?? null, billDisc: discPaise, coinsUsed: coinsN, salesBy, payments, creditNotes, unpaid, approval: approval.current,
        alterations: Object.entries(alts).map(([vid, a]) => billAlteration(vid, a.form, a.mode))
      })
      setMsg(null); announceSale()
      setDlg({ t: 'receipt', bill }) // nothing prints until staff press Print receipt
    } catch (e) {
      const text = e instanceof Error ? e.message : 'Something went wrong.'
      // A refused approval (wrong PIN, or locked after too many tries) goes back to the approval dialog with the real reason.
      if (approval.current && /approv|PIN/i.test(text)) { approval.current = undefined; setMsg(null); setDlg({ t: 'approval', reasons: approvalReasons(), error: text }) }
      else setMsg({ ok: false, text })
    }
  }

  /* ----- hold / resume ----- */
  async function hold() {
    if (!cart.length) return setMsg({ ok: false, text: 'Nothing to hold.' })
    const ok = await attempt(() => window.api.billing.hold({ lines: cart.map((l) => lineInput(l, toPaise(l.disc))), customerId: customer?.id ?? null, customerMobile: customer?.mobile ?? null, billDisc: discPaise, salesBy: salesBy || null }))
    const hadAlts = Object.keys(alts).length > 0
    if (ok) { clearBill(); void loadHeld(); setMsg({ ok: true, text: hadAlts ? 'Bill held. The alteration requests are not kept: add them again after resuming.' : 'Bill held. Find it under "Held".' }) }
  }

  async function resume(h: HeldBillDto) {
    const payload = await run(() => window.api.billing.resume(h.id))
    if (!payload) return
    const items = await run(() => window.api.billing.variants(payload.lines.map((l) => l.variantId)))
    if (!items) return
    const byId = new Map(items.map((v) => [v.id, v]))
    clearBill()
    // Stock may have changed while the bill was held: keep only what can still be sold, and say so.
    const notes: string[] = []
    const back: CartLine[] = []
    notes.push(...payload.notes)
    for (const l of payload.lines) {
      const v = byId.get(l.variantId)
      if (!v) { notes.push('an item that is no longer available was removed'); continue }
      if (l.serials?.length) { back.push({ key: newKey(), v, qty: l.serials.length, disc: l.disc ? String(l.disc / 100) : '', serials: l.serials, ...(l.bunch ? { bunch: l.bunch } : {}) }); continue }
      const qty = Math.min(l.qty, v.stock)
      if (qty <= 0) { notes.push(`${v.label} is out of stock and was removed`); continue }
      if (qty < l.qty) notes.push(`${v.label} reduced to ${qty} (all that is in stock)`)
      back.push({ key: newKey(), v, qty, disc: l.disc ? String(l.disc / 100) : '' })
    }
    setCart(back)
    if (payload.billDisc) { setDiscMode('flat'); setBillDisc(String(payload.billDisc / 100)) }
    if (payload.salesBy) setSalesBy(payload.salesBy)
    if (payload.customerMobile) { setMobile(payload.customerMobile); void findCustomer(payload.customerMobile) }
    if (notes.length) setMsg({ ok: false, text: `Bill resumed, but ${notes.join('; ')}.` })
    setDlg(null); void loadHeld()
  }

  /* ----- keyboard: F2 search, F4 customer, F9 pay, Esc clear ----- */
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined)
  keys.current = (e) => {
    if (dlg || !ctx?.session) return
    if (e.key === 'F2') { e.preventDefault(); scanRef.current?.focus() }
    else if (e.key === 'F4') { e.preventDefault(); setDlg({ t: 'cust' }) }
    else if (e.key === 'F9') { e.preventDefault(); startPay() }
    else if (e.key === 'Escape') clearBill()
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [])

  const exactBarcode = results.length === 1 && results[0]!.barcode === q.trim()
  const RESULT_LIST = (
    <div className="results">
      {results.map((v) => (
        <button key={v.id} onClick={() => add(v, true)} style={v.stock <= 0 ? { opacity: 0.6 } : undefined}>
          <span>{v.label}</span>
          <span className="sub num">{formatRupees(v.price)} · {v.stock > 0 ? `stock ${v.stock}` : <b style={{ color: 'var(--bad)' }}>out of stock</b>}</span>
        </button>
      ))}
    </div>
  )
  const gstTotal = totals.cgst + totals.sgst
  const pieces = cart.reduce((a, l) => a + l.qty, 0) // pieces of stock: an alteration charge is not one

  return (
    <>
      <div className="billing">
        <Categories value={cat} onChange={setCat} />

        <div className="bmid">
          <div className="bsearch">
            <label className="search grow" htmlFor="scan">
              <Icon name="srch" />
              <input id="scan" ref={scanRef} onFocus={(e) => e.target.select()} autoFocus autoComplete="off"
                aria-label={removing ? 'Scan the piece to remove' : scanMode === 'add' ? 'Scan the piece to add' : 'Scan barcode or type item name (F2)'}
                placeholder={removing ? 'Scan the piece to remove…' : scanMode === 'add' ? 'Scan the piece to add…' : 'Search item or scan barcode…'} value={q}
                onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void scanEnter(e.currentTarget.value) } }} />
            </label>
            <button className="btn" title="Scan a barcode or sticker (F2)" aria-label="Scan barcode" onClick={() => scanRef.current?.focus()}><Icon name="scan" /></button>
            <button className="btn" aria-pressed={scanMode === 'add'} title="Scan to add" onClick={() => pickMode(scanMode === 'add' ? 'normal' : 'add')}>Scan to add</button>
            <button className="btn" aria-pressed={removing} title="Scan to remove" onClick={() => pickMode(removing ? 'normal' : 'remove')}>Scan to remove</button>
            <button className="btn" onClick={() => setDlg({ t: 'held' })}>Held bills <span className="chip acc">{heldCount}</span></button>
          </div>
          {scanMode !== 'normal' && (
            <div className={`banner ${removing ? 'bad' : 'good'}`} role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <b>{removing ? 'Scan to remove: scan each piece to take off the bill' : 'Scan to add: scan each piece to put on the bill'}</b>
              <span style={{ display: 'flex', gap: 6 }}>
                <button className={`btn sm${removing ? '' : ' p'}`} aria-pressed={!removing} onClick={() => pickMode('add')}>Scan to add</button>
                <button className={`btn sm${removing ? ' p' : ''}`} aria-pressed={removing} onClick={() => pickMode('remove')}>Scan to remove</button>
                <button className="btn sm" onClick={() => pickMode('normal')}>Done</button>
              </span>
            </div>
          )}
          {ctx && !ctx.session && skipOpen && <div className="banner bad" role="alert">The day has not been started, so bills cannot be saved. <button className="btn sm" onClick={() => setSkipOpen(false)}>Start the day</button></div>}
          {/* a typed search shows the same product tiles as browsing; item-level matches no tile covers (a serial) stay as a list */}
          {results.length > 0 && !exactBarcode && <div className="bgrid"><BrowseItems cat="" query={q.trim()} onPick={(v) => void add(v, true)} fallback={RESULT_LIST} /></div>}
          {scanMode === 'normal' && !q.trim() && <div className="bgrid"><BrowseItems cat={cat} onPick={(v) => void add(v)} /></div>}
        </div>

        <div className="card cart" data-cart>
          <div className="crow2">
            <div className="cnw">
              <input className="cin" inputMode="numeric" maxLength={10} placeholder="Mobile number" aria-label="Customer mobile number" autoComplete="off" value={customer ? customer.mobile : mobile}
                onChange={(e) => { if (customer) dropCustomer(); const d = e.target.value.replace(/\D/g, '').slice(0, 10); setMobile(d); setMiss(false); if (d.length === 10) void findCustomer(d) }} />
              {!customer && mobRes.length > 0 && (
                <div className="cdd" role="listbox">
                  {mobRes.map((x) => <button key={x.id} type="button" role="option" onClick={() => { setMobRes([]); setMobile(x.mobile); void findCustomer(x.mobile) }}>{x.name}<small>{x.mobile}</small></button>)}
                </div>
              )}
            </div>
            <div className="cnw">
              <input className="cin" placeholder="Customer name" aria-label="Customer name" autoComplete="off" value={customer ? customer.name : nameQ}
                onChange={(e) => { if (customer) dropCustomer(); setNameQ(e.target.value) }} />
              {!customer && nameRes.length > 0 && (
                <div className="cdd" role="listbox">
                  {nameRes.map((r) => <button key={r.id} type="button" role="option" onClick={() => { setNameQ(''); setNameRes([]); setMobile(r.mobile); void findCustomer(r.mobile) }}>{r.name}<small>{r.mobile}</small></button>)}
                </div>
              )}
            </div>
            <button type="button" className="sqb" title="New customer (F4)" aria-label="New customer" onClick={() => setDlg({ t: 'customer' })}><Icon name="plus" /></button>
            <button type="button" className="sqb" title="Add an alteration for this customer" aria-label="Alteration" onClick={() => { const last = cart[cart.length - 1]; if (!last) return setMsg({ ok: false, text: 'Add an item first.' }); openAlt(last.v.id) }}><Icon name="cut" /></button>
          </div>
          {(customer || miss) && (
            <div className="cinfo2">
              {miss && !customer && <span>No customer with this number. Tap + to add.</span>}
              {customer && <>
                {ctx?.coins.on && <span>{customer.coins} coins</span>}
                {sizesText(customer.sizes) && <span aria-label="Usual sizes">{sizesText(customer.sizes)}</span>}
                {customer.gstin && <span>GSTIN {customer.gstin} (business bill)</span>}
                {notes.length > 0 && <span>Credit notes: <b>{formatRupees(notes.reduce((a, n) => a + n.balance, 0))}</b></span>}
              </>}
            </div>
          )}
          {node && <div className="cmsg">{node}</div>}
          {ctx && ctx.salespeople.length > 1 && (
            <div className="row bsold" style={{ alignItems: 'center' }}>
              <label htmlFor="salesBy" className="sub">Sold by</label>
              <select id="salesBy" value={salesBy} onChange={(e) => setSalesBy(e.target.value)}>
                {ctx.salespeople.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          )}
          <div className="chead"><span>Items{cart.length > 0 && <button type="button" className="clr" onClick={() => { setCart([]); setAlts({}) }}>Clear all</button>}</span><span>Qty</span><span>Amount</span></div>

          <div className="lines">
            {cart.length ? totals.lines.slice(0, cart.length).map((l, i) => {
              const line = cart[i]!
              const alt = alts[line.v.id]
              const disc = toPaise(line.disc)
              return (
                // a click anywhere on the item (not on its boxes and buttons) shows all its details
                <div className="ln" key={line.key} onClick={(e) => { if (!(e.target as HTMLElement).closest('input, button, .qty')) setDlg({ t: 'line', key: line.key }) }}>
                  <div className="lnm">
                    <b>{line.v.name}</b>
                    <small title={`${line.v.colour} · ${line.v.size} · ${line.bunch ?? line.v.barcode} · ${line.v.stock} in stock · GST ${l.rate}%`}>
                      Size {line.v.size} · {formatRupees(line.v.price)} each{line.bunch ? ` · bunch of ${line.qty}` : ''}{line.serials ? <> · Serial {line.serials.join(', ')}</> : null}
                      {alt && <span className="ctag good"> · ✂ Alteration</span>}
                    </small>
                    {line.v.offer && (
                      <small className="coffer" aria-label="Product discount">
                        MRP <s>{formatRupees(line.v.mrp)}</s> · Product discount <b>{offerText(line.v.offer)}</b>
                      </small>
                    )}
                    {disc > 0 && <small className="coffer" aria-label="Item discount">Item discount −{formatRupees(disc)}</small>}                  </div>
                  {line.serials
                    ? <span className="num cqty"><b>× {line.qty}</b></span>
                    : <span className="qty cqty"><button aria-label="Less" onClick={() => setQty(i, -1)}>−</button><span className="num">{line.qty}</span><button aria-label="More" onClick={() => setQty(i, 1)}>+</button></span>}
                  {/* the item's own amount: the bill-wide discount is shown once in the totals, not taken off each item */}
                  <b className="num lamt">{formatRupees(line.v.price * line.qty - disc)}</b>
                </div>
              )
            }) : <div className="empty">Tap an item or scan a barcode<br />to start the bill</div>}
            {charges.map((c, k) => {
              const l = totals.lines[cart.length + k]!
              return (
                <div className="line" key={'alt' + c.v.id}>
                  <div className="grow"><div className="row" style={{ flexWrap: 'nowrap' }}><b className="grow">Alteration charge</b><b className="num">{formatRupees(c.price)}</b></div><small>for {c.v.label} · GST {l.rate}%</small></div>
                </div>
              )
            })}
          </div>

          <div className="sumrow">
            <span>Total Qty: <b>{pieces}</b></span>
            <span>Items: <b>{cart.length}</b></span>
            {ctx?.coins.on && customer && customer.coins > 0 && (
              <label className="check"><input type="checkbox" checked={coinsN > 0} disabled={maxCoins === 0} onChange={(e) => setCoinsUse(e.target.checked ? String(maxCoins) : '')} />Loyalty ({customer.coins})</label>
            )}
          </div>
          {(totals.billDisc > 0 || coinsN > 0) && (
            <div className="rows2">
              {totals.billDisc > 0 && <div><span>Discount</span><span>−{formatRupees(totals.billDisc)}</span></div>}
              {coinsN > 0 && <div><span>Loyalty coins</span><span>−{formatRupees(coinsN * coinPaise(coinCfg!))}</span></div>}
            </div>
          )}
          <div className="payrow"><span>Payable Amount:</span><b className="num">{formatRupees(totals.grand)}</b></div>
          {approval.current && <span className="chip good">Approved by {ctx?.approvers.find((a) => a.id === approval.current?.staffId)?.name}</span>}
          <div className="acts3">
            <button type="button" className="h" onClick={() => void hold()}>Hold</button>
            <button type="button" className="d" onClick={() => setDlg({ t: 'disc' })}>Add Discount{totals.billDisc > 0 || coinsN > 0 ? ' ✓' : ''}</button>
            <button type="button" className="c" disabled={!cart.length || !ctx?.session} onClick={startPay}>Confirm Payment</button>
          </div>
        </div>
      </div>

      {dlg?.t === 'cust' && (
        <Modal title="Select customer" onClose={() => setDlg(null)}>
          <CustomerBox label="Mobile or name" autoFocus search={(q) => window.api.customers.list(q)} value={mobile} inputRef={mobileRef}
            onChange={(t) => { setMobile(t); setMiss(false) }}
            onFind={(n) => void findCustomer(n).then((ok) => { if (ok) setDlg(null) })}
            onPick={(cu) => { setMobile(cu.mobile); setMiss(false); void findCustomer(cu.mobile).then((ok) => { if (ok) setDlg(null) }) }} />
          {miss && <div className="row" style={{ alignItems: 'center' }}><span className="sub grow">No customer with this number.</span><button className="btn sm p" onClick={() => setDlg({ t: 'customer' })}>Add customer</button></div>}
          {!mobile.trim() && <CustomerList onPick={(m) => { setMobile(m); setMiss(false); void findCustomer(m).then((ok) => { if (ok) setDlg(null) }) }} />}
          <div className="hint">Select or add a customer. A bill cannot be paid without one.</div>
          <div className="mfoot">
            <button className="btn" onClick={() => setDlg(null)}>Cancel</button>
            <button className="btn p" onClick={() => setDlg({ t: 'customer' })}>+ New customer</button>
          </div>
        </Modal>
      )}
      {dlg?.t === 'disc' && (
        <Modal title="Discount & coins" onClose={() => setDlg(null)}>
          <div className="f">
            <label htmlFor="billDisc">Discount type</label>
            <div className="row" style={{ gap: 8 }} role="group" aria-label="Discount type">
              <button type="button" className={'btn sm' + (discMode === 'flat' ? ' p' : '')} aria-pressed={discMode === 'flat'} onClick={() => setDiscMode('flat')}>Flat ₹</button>
              <button type="button" className={'btn sm' + (discMode === 'pct' ? ' p' : '')} aria-pressed={discMode === 'pct'} onClick={() => setDiscMode('pct')}>Percentage %</button>
            </div>
          </div>
          <div className="f"><label htmlFor="billDisc">{discMode === 'pct' ? 'Bill discount %' : 'Bill discount ₹'}</label>
            {discMode === 'pct'
              ? <input id="billDisc" type="text" inputMode="decimal" autoComplete="off" autoFocus placeholder="0" value={discPct} onChange={(e) => setDiscPct(cleanAmountInput(e.target.value, 100))} />
              : <input id="billDisc" type="text" inputMode="decimal" autoComplete="off" autoFocus placeholder="0" value={billDisc} onChange={(e) => setBillDisc(cleanAmountInput(e.target.value, net0 / 100))} />}
            {discMode === 'pct' && discPaise > 0 && <div className="hint">= {formatRupees(discPaise)} off</div>}
          </div>
          {ctx?.coins.on && customer && customer.coins > 0 ? (
            <div className="f"><label htmlFor="coinsUse">Use coins (balance {customer.coins}, this bill up to {maxCoins})</label>
              <div className="row" style={{ alignItems: 'center' }}>
                <input id="coinsUse" type="number" min="0" max={maxCoins} step="1" disabled={maxCoins === 0} style={{ flex: 1 }} value={coinsUse} onChange={(e) => setCoinsUse(e.target.value)} />
                <button className="btn sm" disabled={maxCoins === 0} onClick={() => setCoinsUse(String(maxCoins))}>Use max</button>
              </div></div>
          ) : ctx?.coins.on ? <div className="hint">{customer ? `${customer.name} has no coins yet.` : 'Add a customer to use coins.'}</div> : null}
          <BillPreview amountsOnly cart={cart} charges={charges} totals={totals} scheme={scheme} gstTotal={gstTotal} coinsN={coinsN} customer={null} label="Total" />
          <div className="mfoot"><button className="btn p" onClick={() => setDlg(null)}>Apply</button></div>
        </Modal>
      )}
      {ctx && !ctx.session && !skipOpen && <OpeningModal onStarted={() => void loadCtx()} onSkip={() => setSkipOpen(true)} />}
      {dlg?.t === 'line' && (() => {
        const i = cart.findIndex((l) => l.key === dlg.key)
        const line = cart[i]
        const sums = totals.lines[i]
        return line && sums ? <LineDetails line={line} sums={sums} photo={photos[line.v.id] ?? null} alteration={alts[line.v.id] ?? null} onClose={() => setDlg(null)} /> : null
      })()}
      {dlg?.t === 'pay' && ctx && customer && <PayModal first={payFirst} customer={customer} preview={<BillPreview compact amountsOnly label="Bill total" cart={cart} charges={charges} totals={totals} scheme={scheme} gstTotal={gstTotal} coinsN={coinsN} customer={customer} />} grand={totals.grand} creditBalance={notes.reduce((a, n) => a + n.balance, 0)} error={msg && !msg.ok ? msg.text : undefined} onBack={() => { setMsg(null); setDlg(null) }} onSave={saveBill} />}
      {dlg?.t === 'approval' && ctx && (
        <ApprovalModal reasons={dlg.reasons} error={dlg.error} approvers={ctx.approvers}
          onCancel={() => setDlg(null)} onApprove={(a) => { approval.current = a; setDlg({ t: 'pay' }) }} />
      )}
      {dlg?.t === 'alt' && altCtx && customer && (() => {
        const line = cart.find((l) => l.v.id === dlg.variantId)
        if (!line) return null
        return <AltCartModal ctx={altCtx} label={line.v.label} customerName={customer.name} draft={alts[line.v.id]}
          onClose={() => setDlg(null)}
          onSave={(d) => { setAlts((a) => ({ ...a, [line.v.id]: d })); setDlg(null) }}
          onRemove={() => { setAlts((a) => { const { [line.v.id]: _gone, ...rest } = a; return rest }); setDlg(null) }} />
      })()}
      {dlg?.t === 'held' && <HeldModal onClose={() => setDlg(null)} onResume={(h) => void resume(h)} />}
      {dlg?.t === 'customer' && <CustomerModal mobile={isIndianMobile(mobile) ? mobile : ''} onClose={() => setDlg(null)} onSaved={(c) => { setCustomer(c); setMobile(c.mobile); setMiss(false); setDlg(null) }} />}
      {dlg?.t === 'receipt' && ctx && <ReceiptModal bill={dlg.bill} ctx={ctx} onNew={() => { setDlg(null); clearBill(); void loadCtx(); void loadHeld() }} />}
    </>
  )
}

/* ---------- dialogs ---------- */

/** Shared by Billing (first bill of the day) and Day end ("Open the day"). */
export function OpeningModal({ onStarted, onSkip }: { onStarted: () => void; onSkip?: () => void }) {
  const [cash, setCash] = useState('2000')
  const { attempt, node } = useMsg()
  const start = async () => { if (await attempt(() => window.api.billing.openDay(toPaise(cash)))) onStarted() }
  return (
    <Modal title="Start the day" onClose={() => onSkip?.()}>
      <p style={{ margin: 0 }}>Count the cash in the drawer before the first bill.</p>
      {node}
      <div className="f"><label htmlFor="oc">Opening cash ₹</label>
        <input id="oc" type="number" min="0" className="big" autoFocus value={cash} onChange={(e) => setCash(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void start()} /></div>
      <div className="mfoot">{onSkip && <button className="btn" onClick={onSkip}>Not now</button>}<button className="btn p" onClick={() => void start()}>Start day</button></div>
    </Modal>
  )
}

/** Shared by Billing, Stock out, Stock adjust and Stock count: a manager or owner picks their name and types their PIN. */
export function ApprovalModal({ reasons, error, approvers, onCancel, onApprove }: {
  reasons: string[]; error?: string; approvers: BillingContext['approvers']; onCancel: () => void; onApprove: (a: { staffId: string; pin: string }) => void
}) {
  const [who, setWho] = useState(approvers[0]?.id ?? '')
  const [pin, setPin] = useState('')
  const go = () => pin && onApprove({ staffId: who, pin })
  return (
    <Modal title="Manager approval" onClose={onCancel}>
      {reasons.map((r) => <p key={r} style={{ margin: 0 }}>{r}</p>)}
      <div className="f"><label htmlFor="ap-who">Approved by</label>
        <select id="ap-who" value={who} onChange={(e) => setWho(e.target.value)}>{approvers.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.role})</option>)}</select></div>
      <div className="f"><label htmlFor="ap">Their PIN</label>
        <input id="ap" type="password" inputMode="numeric" maxLength={4} className="big" autoComplete="off" autoFocus value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && go()} /></div>
      <div className="err" role="alert">{error ?? ''}</div>
      <div className="mfoot"><button className="btn" onClick={onCancel}>Cancel</button><button className="btn p" onClick={go}>Approve</button></div>
    </Modal>
  )
}

const MODES: { k: PayMode; label: string; icon: IconName }[] = [{ k: 'cash', label: 'Cash', icon: 'cash' }, { k: 'upi', label: 'UPI', icon: 'swap' }, { k: 'card', label: 'Card', icon: 'card' }]

/** Confirm payment: the amount, Cash / UPI / Card, the cash received and the change. Part payment, split and credit notes are one tap away. */
function PayModal(p: Parameters<typeof PayDetailModal>[0]) {
  const { grand, error, onBack, onSave } = p
  const [more, setMore] = useState(false)
  const [mode, setMode] = useState<PayMode>(p.first ?? 'cash')
  const [recv, setRecv] = useState(String(grand / 100))
  const [busy, setBusy] = useState(false)
  if (more) return <PayDetailModal {...p} onBack={() => setMore(false)} />
  const got = toPaise(recv)
  const change = Math.max(0, got - grand)
  const short = mode === 'cash' && got < grand
  const confirm = async () => {
    if (busy || short) return
    setBusy(true)
    await onSave([{ mode, amount: grand }], 0, 0)
    setBusy(false)
  }
  return (
    <Modal title="Confirm payment" onClose={onBack}>
      <div className="cpay">
        <div className="sub cpay-l">Payable amount</div>
        <div className="cpay-amt num">{formatRupees(grand)}</div>
        <div className="rseg cpay-seg" role="group" aria-label="Paid by">
          {MODES.map((m) => <button type="button" key={m.k} className={mode === m.k ? 'on' : ''} aria-pressed={mode === m.k} onClick={() => setMode(m.k)}>{m.label}</button>)}
        </div>
        {mode === 'cash' && (
          <div className="cpay-f">
            <label htmlFor="cpay-r">Cash received ₹</label>
            <input id="cpay-r" className="pin" type="text" inputMode="decimal" autoComplete="off" autoFocus value={recv} onFocus={(e) => e.target.select()}
              onChange={(e) => setRecv(cleanAmountInput(e.target.value, 10000000))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void confirm() } }} />
            <div className="sub">{short ? `Short by ${formatRupees(grand - got)}` : `Change to return: ${formatRupees(change)}`}</div>
          </div>
        )}
        <div className="err" role="alert">{error ?? ''}</div>
        <div className="cpay-foot">
          <button type="button" className="btn" onClick={onBack}>Cancel</button>
          <button type="button" className="btn g lg" disabled={busy || short} onClick={() => void confirm()}>Confirm &amp; print bill</button>
        </div>
        <button type="button" className="cpay-more" onClick={() => setMore(true)}>Part payment, split or credit note…</button>
      </div>
    </Modal>
  )
}

/**
 * How the bill is settled: paid in full, or (partly) due. One amount paid one way, or "Split" with an amount each
 * for cash, UPI and card; what is not paid now is due from the customer. A credit note the customer holds comes off first.
 */
function PayDetailModal({ first = 'cash', preview, grand, customer, creditBalance, error, onBack, onSave }: { first?: PayMode; preview: ReactNode; grand: number; customer: CustomerDto; creditBalance: number; error?: string; onBack: () => void; onSave: (p: { mode: PayMode; amount: number }[], credit: number, unpaid: number) => Promise<void> }) {
  const [mode, setMode] = useState<PayMode>(first)
  const [amt, setAmt] = useState(String(grand / 100))
  const [useCredit, setUseCredit] = useState(false)
  const [busy, setBusy] = useState(false)
  const credit = useCredit ? Math.min(creditBalance, grand) : 0
  const payable = grand - credit
  const [split, setSplit] = useState(false)
  const [parts, setParts] = useState<Record<PayMode, string>>({ cash: '', upi: '', card: '' })
  const sumOf = (p: Record<PayMode, string>) => MODES.reduce((n, m) => n + toPaise(p[m.k]), 0)
  const paid = Math.min(split ? sumOf(parts) : toPaise(amt), payable)
  const due = payable - paid
  const noParts = { cash: '', upi: '', card: '' }
  /** what one method can still take: the payable amount less what the other two already hold */
  const roomFor = (k: PayMode) => Math.max(0, payable - sumOf(parts) + toPaise(parts[k]))
  const setPart = (k: PayMode, v: string) => setParts({ ...parts, [k]: cleanAmountInput(v, roomFor(k) / 100) })
  const fillRest = (k: PayMode) => setParts({ ...parts, [k]: roomFor(k) ? String(roomFor(k) / 100) : '' })
  const payFull = () => {
    if (!split) return setAmt(String(payable / 100))
    if (paid < payable) fillRest(MODES.find((m) => !toPaise(parts[m.k]))?.k ?? 'cash')
  }
  const payNothing = () => { setAmt(''); setParts(noParts) }
  const startSplit = () => {
    if (split) return
    setSplit(true)
    // a part payment already typed stays on its method; a full one is cleared so it can be divided
    setParts(paid > 0 && paid < payable ? { ...noParts, [mode]: amt } : noParts)
  }
  const pickMode = (k: PayMode) => {
    if (split) { setSplit(false); setAmt(paid > 0 ? String(paid / 100) : String(payable / 100)) }
    setMode(k)
  }
  const toggleCredit = (on: boolean) => {
    setUseCredit(on)
    setParts(noParts)
    setAmt(String((grand - (on ? Math.min(creditBalance, grand) : 0)) / 100)) // start again from what is left to pay
  }
  const save = async () => {
    if (busy) return
    setBusy(true)
    const payments = split ? MODES.map((m) => ({ mode: m.k, amount: toPaise(parts[m.k]) })).filter((x) => x.amount > 0) : paid > 0 ? [{ mode, amount: paid }] : []
    await onSave(payments, credit, due)
    setBusy(false) // only matters when saving failed and this dialog stays open
  }
  return (
    <Modal title="Payment" wide onClose={onBack}>
      <div className="payx">
        <div className="payx-side">
          <div className="payx-cust">
            <Avatar name={customer.name} />
            <span><b>{customer.name}</b><span className="sub">{customer.due > 0 ? `Existing due ${formatRupees(customer.due)}` : customer.mobile}</span></span>
          </div>
          {preview}
        </div>
        <div className="payx-main">
          <h3>How is this bill settled?</h3>
          <div className="payx-seg" role="group" aria-label="Paid or due">
            <button type="button" aria-pressed={due === 0} onClick={payFull}>Paid in full</button>
            <button type="button" aria-pressed={due > 0} onClick={payNothing}>Due</button>
          </div>
          {creditBalance > 0 && (
            <label className="check"><input type="checkbox" checked={useCredit} onChange={(e) => toggleCredit(e.target.checked)} />
              Use credit note (balance {formatRupees(creditBalance)}){credit > 0 ? `: −${formatRupees(credit)}` : ''}</label>
          )}
          <div className="f">
            {split ? (
              <div className="payx-split" role="group" aria-label="Split payment">
                {MODES.map((m, i) => (
                  <div className="f" key={m.k}>
                    <label htmlFor={'pay-' + m.k}>{m.label}</label>
                    <span className="payx-box">
                      <span aria-hidden="true">₹</span>
                      <input id={'pay-' + m.k} type="text" inputMode="decimal" autoComplete="off" placeholder="0" autoFocus={i === 0} value={parts[m.k]} onFocus={(e) => e.target.select()}
                        onChange={(e) => setPart(m.k, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save() } }} />
                    </span>
                    <button type="button" className="btn sm" disabled={due === 0} onClick={() => fillRest(m.k)} aria-label={`Put the rest on ${m.label}`}>Rest</button>
                  </div>
                ))}
              </div>
            ) : (<>
            <label htmlFor="pay-amt">Amount customer has paid</label>
            <div className="payx-amt">
              <span className="payx-box">
                <span aria-hidden="true">₹</span>
                <input id="pay-amt" type="text" inputMode="decimal" autoComplete="off" placeholder="0" autoFocus value={amt} onFocus={(e) => e.target.select()}
                  onChange={(e) => setAmt(cleanAmountInput(e.target.value, payable / 100))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save() } }} />
              </span>
              <button type="button" className="btn" onClick={payFull}>Full</button>
            </div>
            </>)}
            <b role="status">{due === 0 ? 'Paid in full. Nothing left to collect' : paid === 0 ? `Nothing paid. ${formatRupees(due)} stays due` : `${formatRupees(due)} will stay due`}</b>
          </div>
          {/* both blocks always take their space, so the dialog keeps one size whatever is picked */}
          <div className="f">
            <span className="sub">Paid by</span>
            <div className="payx-modes" role="group" aria-label="Paid by">
              {MODES.map((m) => <button type="button" key={m.k} disabled={!split && paid === 0} aria-pressed={!split && paid > 0 && mode === m.k} onClick={() => pickMode(m.k)}><Icon name={m.icon} size={20} />{m.label}</button>)}
              <button type="button" aria-pressed={split} onClick={startSplit}>Split</button>
            </div>
          </div>
          <div className="tot" style={due > 0 ? undefined : { visibility: 'hidden' }}>
            <span>Earlier due</span><span className="num">{formatRupees(customer.due)}</span>
            <span>This bill</span><span className="num">{formatRupees(due)}</span>
            <span>Total due from {customer.name}</span><span className="num"><b>{formatRupees(customer.due + due)}</b></span>
          </div>
          <div className="payx-end">
            <span className={`chip ${due === 0 ? 'good' : paid > 0 ? 'warn' : 'bad'}`}>Bill will be marked {due === 0 ? 'PAID' : paid > 0 ? 'PART PAID' : 'DUE'}</span>
            <div className="err" role="alert">{error ?? ''}</div>
            <div className="payx-foot">
              <button type="button" className="btn lg" onClick={onBack}>Back</button>
              <button type="button" className="btn acc lg" disabled={busy} onClick={() => void save()}>
                Save bill · {due === 0 ? `Paid ${formatRupees(paid + credit)}` : paid === 0 ? `Due ${formatRupees(due)}` : `Paid ${formatRupees(paid)}, due ${formatRupees(due)}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  )
}

/** Everything about one item on the bill being made: its serial numbers, discounts and GST. */
function LineDetails({ line, sums, photo, alteration, onClose }: { line: CartLine; sums: CalcLine; photo: string | null; alteration: AltDraft | null; onClose: () => void }) {
  const { v, qty } = line
  const itemDisc = toPaise(line.disc)
  const row = (label: string, value: string) => <><span>{label}</span><span className="num">{value}</span></>
  return (
    <Modal title={v.name} onClose={onClose}>
      <div className="row" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
        <Thumb src={photo} size={96} kind={v.icon} colour={v.colour} />
        <div className="grow">
          <div><b>{v.colour} · {v.size}</b></div>
          <div className="sub">{line.bunch ? `Bunch ${line.bunch}` : <>Barcode <span className="mono">{v.barcode}</span></>}</div>
          <div className="sub">{v.stock} in stock</div>
        </div>
      </div>
      {line.serials && (
        <div>
          <div className="sub">Serial numbers ({line.serials.length})</div>
          <div className="serials" aria-label="Serial numbers">{line.serials.map((s) => <span className="chip mono" key={s}>{s}</span>)}</div>
        </div>
      )}
      <div className="tot">
        {row('MRP (each)', formatRupees(v.mrp))}
        {v.offer && row(`Product discount (${offerText(v.offer)})`, `−${formatRupees(v.offer.amount)} each`)}
        {row('Price (each)', formatRupees(v.price))}
        {row('Quantity', String(qty))}
        {row('Amount', formatRupees(v.price * qty))}
        {v.offer && row('Saved on MRP', formatRupees(v.offer.amount * qty))}
        {itemDisc > 0 && row('Item discount', `−${formatRupees(itemDisc)}`)}
        {sums.share > 0 && row('Share of bill discount and coins', `−${formatRupees(sums.share)}`)}
        <span className="g">Item total</span><span className="g">{formatRupees(sums.total)}</span>
        {sums.rate > 0 && row(`CGST ${sums.rate / 2}% (included)`, formatRupees(sums.cgst))}
        {sums.rate > 0 && row(`SGST ${sums.rate / 2}% (included)`, formatRupees(sums.sgst))}
      </div>
      {alteration && <div className="hint">✂ Alteration is added for this item.</div>}
      <div className="mfoot"><button className="btn p" autoFocus onClick={onClose}>Close</button></div>
    </Modal>
  )
}

/** Billing → Select customer: every customer (A to Z) before anything is typed; a click puts them on the bill. */
function CustomerList({ onPick }: { onPick: (mobile: string) => void }) {
  const [rows, setRows] = useState<CustomerListRow[] | null>(null)
  useEffect(() => { void window.api.customers.list('').then(setRows, () => setRows([])) }, [])
  if (!rows) return <div className="empty">Loading…</div>
  if (!rows.length) return null
  return (
    <div className="clist cpick">
      {rows.slice(0, 200).map((c) => (
        <button key={c.id} type="button" className="crow" onClick={() => onPick(c.mobile)}>
          <Avatar name={c.name} />
          <span className="grow"><b>{c.name}</b><span className="muted" style={{ display: 'block', fontSize: 11.5 }}>{c.mobile}</span></span>
          <span className="chip">{c.visits} visit{c.visits === 1 ? '' : 's'}</span>
        </button>
      ))}
    </div>
  )
}

function HeldModal({ onClose, onResume }: { onClose: () => void; onResume: (h: HeldBillDto) => void }) {
  const [rows, setRows] = useState<HeldBillDto[] | null>(null)
  useEffect(() => { void window.api.billing.held().then(setRows, () => setRows([])) }, [])
  return (
    <Modal title="Held bills" wide onClose={onClose}>
      {rows?.length ? (
        <div className="tw"><table>
          <thead><tr><th>Held at</th><th>Customer</th><th>Items</th><th>By</th><th /></tr></thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.id}>
                <td>{fmtDate(h.at)}</td>
                <td>{h.customerName || h.customerMobile ? <><b>{h.customerName ?? '—'}</b><div className="sub num">{h.customerMobile ?? ''}</div></> : <span className="sub">Walk-in</span>}</td>
                <td>{h.itemNames.map((n, i) => <div key={i}>{n}</div>)}</td>
                <td>{h.staffName}</td>
                <td><button className="btn sm p" onClick={() => onResume(h)}>Resume</button></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <div className="empty">No held bills.</div>}
      <div className="mfoot"><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  )
}

/** Add customer from the bill: the same dialog as the Customers screen (contact, birthday, anniversary, notes, GSTIN, consent). */
export function CustomerModal({ mobile, onClose, onSaved }: { mobile: string; onClose: () => void; onSaved: (c: CustomerDto) => void }) {
  return (
    <CustomerForm editing={null} mobile={mobile} onClose={onClose}
      onSaved={(p) => { void window.api.customers.find(p.mobile).then((c) => { if (c) onSaved(c) }) }} />
  )
}

const payName = (m: string): string => (m === 'upi' ? 'UPI' : m === 'credit_note' ? 'Credit note' : m.charAt(0).toUpperCase() + m.slice(1))

/** The top of the receipt after a sale: an animated tick and what happened, from the saved bill only. */
function PaidHeader({ bill }: { bill: BillDto }) {
  const pcs = bill.lines.reduce((a, l) => a + (l.service ? 0 : l.qty), 0)
  const modes = [...new Set(bill.payments.map((p) => payName(p.mode)))].join(' + ')
  const steps = [
    `Bill ${bill.no} saved`,
    ...(pcs ? [`Stock updated · ${pcs} pc${pcs === 1 ? '' : 's'} taken off`] : []),
    ...(bill.coinsEarned ? [`${bill.coinsEarned} coins added for ${bill.customer?.name ?? 'the customer'}`] : [])
  ]
  return (
    <div className="paid">
      <svg className="tick" viewBox="0 0 80 80" aria-hidden="true"><circle pathLength={1} cx="40" cy="40" r="34" /><path pathLength={1} d="M25 41 l11 11 l20 -23" /></svg>
      <h3>{bill.due > 0 ? 'Bill saved · not fully paid' : 'Payment received'}</h3>
      <div className="sub">{formatRupees(bill.grand)}{modes ? ` · ${modes}` : ''}{bill.due > 0 ? ` · unpaid ${formatRupees(bill.due)}` : ''}</div>
      <div className="steps">{steps.map((t, i) => <div key={i} style={{ animationDelay: `${0.6 + i * 0.35}s` }}><i>✓</i>{t}</div>)}</div>
    </div>
  )
}

export function ReceiptModal({ bill, ctx, onNew }: { bill: BillDto; ctx: BillingContext; onNew: () => void }) {
  const [tags, setTags] = useState<{ jobs: AltJobDto[]; actx: AltContext } | null>(null)
  const { run: runP, node: printMsg } = useMsg()
  // "Print receipt after payment" (Settings): once, as the receipt opens
  useEffect(() => { if (autoPrintOn()) void runP(() => window.api.print.receipt(bill.id), 'Sent to the receipt printer.') }, []) // eslint-disable-line react-hooks/exhaustive-deps
  async function showTags() {
    try {
      const [jobs, actx] = await Promise.all([window.api.alterations.byBill(bill.id), window.api.alterations.context()])
      setTags({ jobs, actx })
    } catch { /* the receipt stays open */ }
  }
/* WHATSAPP-FUTURE: send the bill on WhatsApp (a walk-in has no number on the bill: ask for it here)
  // A walk-in has no number on the bill: ask for it here, only when the shop wants to send the bill on WhatsApp.
  const [typed, setTyped] = useState('')
  const mobile = bill.customer?.mobile ?? (isIndianMobile(typed) ? typed : null)
  const noConsent = !!bill.customer && bill.customer.waConsent === false // they have not agreed to WhatsApp bills
  const wa = mobile && !noConsent ? `https://wa.me/91${mobile}?text=${encodeURIComponent(whatsappText(bill, ctx.shop))}` : null
*/
  return (
    <Modal title="Receipt" wide onClose={onNew}>
      <PaidHeader bill={bill} />
      <div className="receipt" aria-label="Receipt">{receiptText(bill, ctx.shop, ctx.gstScheme)}</div>
      {printMsg}
      <div className="mfoot">
        {/* WHATSAPP-FUTURE: {!bill.customer?.mobile && bill.type === 'sale' && <input aria-label="Customer mobile for WhatsApp" inputMode="numeric" maxLength={10} placeholder="Mobile to send on WhatsApp" style={{ width: 190 }} value={typed} onChange={(e) => setTyped(cleanMobile(e.target.value))} />} */}
        {/* WHATSAPP-FUTURE: {wa ? <a className="btn" href={wa} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a> : <button className="btn" disabled title={noConsent ? 'This customer has not agreed to WhatsApp bills. Edit the customer to record their consent.' : "Type the customer's 10-digit mobile to send the bill on WhatsApp"}>Send on WhatsApp</button>} */}
        <button className="btn" onClick={() => void runP(() => window.api.print.receipt(bill.id), 'Sent to the receipt printer.')}>Print receipt</button>
        {bill.alterations?.length ? <button className="btn" onClick={() => void showTags()}>Print tailor tag</button> : null}
        <button className="btn p" autoFocus onClick={onNew}>New bill</button>
      </div>
      {tags && <TagModal jobs={tags.jobs} ctx={tags.actx} onClose={() => setTags(null)} />}
    </Modal>
  )
}

function AltCartModal({ ctx, label, customerName, draft, onClose, onSave, onRemove }: {
  ctx: AltContext; label: string; customerName: string; draft?: AltDraft; onClose: () => void; onSave: (d: AltDraft) => void; onRemove: () => void
}) {
  const [form, setForm] = useState<AltForm>(draft?.form ?? { ...emptyAltForm(ctx), work: ['Other'] })
  const [mode, setMode] = useState<'bill' | 'pickup'>(draft?.mode ?? 'bill')
  const [err, setErr] = useState('')
  const save = () => { const e = altFormError(form); if (e) return setErr(e); onSave({ form, mode }) }
  return (
    <Modal title="New alteration" onClose={onClose}>
      <div className="sub">{label} · {customerName}</div>
      <AltBasics ctx={ctx} value={form} onChange={setForm} idp="ac" />
      {(
        <div className="f"><label>Charge</label>
          <label className="radio-card"><input type="radio" name="alm" checked={mode === 'bill'} onChange={() => setMode('bill')} /><span><b>Add to this bill</b><br /><span className="sub">Customer pays now with the clothes ({ctx.cfg.rate}% GST included)</span></span></label>
          <label className="radio-card"><input type="radio" name="alm" checked={mode === 'pickup'} onChange={() => setMode('pickup')} /><span><b>Collect at pickup</b><br /><span className="sub">Paid when the customer takes the garment</span></span></label></div>
      )}
      <div className="hint">After the bill is saved, a job number (ALT-xxxx) is made and the tailor tag can be printed.</div>
      <div className="err" role="alert">{err}</div>
      <div className="mfoot">{draft && <button className="btn danger" onClick={onRemove}>Remove alteration</button>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn p" onClick={save}>Save alteration</button></div>
    </Modal>
  )
}

/**
 * The bill before payment. In the side panel (`compact`) each item with its discount, then the totals. In the Payment dialog
 * (`amountsOnly`) only the amounts: the items are already on the screen behind it.
 */
function BillPreview({ compact, amountsOnly, label = 'To pay', cart, charges, totals, scheme, gstTotal, coinsN, customer }: {
  compact?: boolean; amountsOnly?: boolean; label?: string; cart: CartLine[]; charges: { v: SellableVariant; price: number }[]; totals: ReturnType<typeof calc>; scheme: string; gstTotal: number; coinsN: number; customer: CustomerDto | null
}) {
  const rows = [
    ...cart.map((l) => ({ key: l.key, name: l.v.name, detail: [l.v.colour, l.v.size].filter(Boolean).join(' · '), serials: l.bunch ? `bunch of ${l.qty}` : l.serials?.join(', ') ?? '', qty: l.qty, price: l.v.price, disc: toPaise(l.disc), offer: l.v.offer, mrp: l.v.mrp })),
    ...charges.map((c, i) => ({ key: 'alt' + i, name: 'Alteration charge', detail: c.v.label, serials: '', qty: 1, price: c.price, disc: 0, offer: null, mrp: 0 }))
  ]
  const saved = cart.reduce((a, l) => a + (l.v.offer?.amount ?? 0) * l.qty, 0)
  return (
    <div style={{ marginBottom: 12 }} aria-label="Bill preview">
      {customer && !compact && !amountsOnly && <div className="sub" style={{ marginBottom: 6 }}>Customer: <b>{customer.name}</b></div>}
      {compact && rows.length > 0 && (
        <div aria-label="Items on this bill" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 8 }}>
          {rows.map((r) => (
            <div key={r.key} style={{ borderBottom: '1px solid var(--line)', paddingBottom: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{r.name}</b><b className="num">{formatRupees(r.price * r.qty - r.disc)}</b></div>
              <div className="sub">{r.detail}{r.serials ? <> · <span className="mono">{r.serials}</span></> : null}</div>
              {r.offer && <div className="coffer">MRP <s>{formatRupees(r.mrp)}</s> · {offerText(r.offer)}</div>}
              <div className="sub" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span>{r.qty} × {formatRupees(r.price)} = {formatRupees(r.price * r.qty)}</span>
                {r.disc > 0 && <span style={{ color: 'var(--good)', fontWeight: 600 }}>Item discount −{formatRupees(r.disc)}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      {!compact && !amountsOnly && <div className="tw" style={{ overflow: 'visible' }}>
        <table>
          <thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Price</th><th className="r">Discount</th><th className="r">Amount</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td><b>{r.name}</b><div className="sub">{r.detail}{r.serials ? <> · <span className="mono">{r.serials}</span></> : null}</div>{r.offer && <div className="coffer">MRP <s>{formatRupees(r.mrp)}</s> · {offerText(r.offer)}</div>}</td>
                <td className="r num">{r.qty}</td>
                <td className="r num">{formatRupees(r.price)}</td>
                <td className="r num">{r.disc > 0 ? `−${formatRupees(r.disc)}` : '—'}</td>
                <td className="r num"><b>{formatRupees(r.price * r.qty - r.disc)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      <div className="tot" style={compact ? undefined : { marginTop: 8 }}>
        <span>Items</span><span className="num">{cart.reduce((a, l) => a + l.qty, 0)}</span>
        {/* the subtotal is the sum of the lines listed above: item discounts are already taken off in each line */}
        <span>Subtotal</span><span className="num">{formatRupees(totals.subtotal - totals.lineDisc)}</span>
        {totals.billDisc > 0 && <><span>Bill discount</span><span className="num">−{formatRupees(totals.billDisc)}</span></>}
        {totals.coinValue > 0 && <><span>Coins ({coinsN})</span><span className="num">−{formatRupees(totals.coinValue)}</span></>}
        <span className="g">{label}</span><span className="g">{formatRupees(totals.grand)}</span>
        <span className="sub incl">{scheme === 'regular' ? 'GST included' : 'Bill of supply (no GST)'}</span><span className="sub num">{formatRupees(gstTotal)}</span>
      </div>
      {saved > 0 && <div className="coffer" style={{ textAlign: 'right' }}>Product discount on MRP: <b>{formatRupees(saved)}</b> (already in the price)</div>}
    </div>
  )
}
