import { mrpOffer } from '@shared/money'
import { dueOf } from './dues'
import { likeAll } from './search'
import { randomUUID } from 'node:crypto'
import { getDb } from '../db'
import { calc, type CalcLineInput } from '@shared/calc'
import { fyOf, localDate } from '@shared/dates'
import { variantLabel } from '@shared/catalogue'
import type { BillDto, BillingContext, BunchScan, HeldBillDto, HeldPayload, NewBillInput, ScannedPiece, SellableVariant, ShopInfo } from '@shared/billing'
import type { GstScheme } from '@shared/types'
import type { Paise } from '@shared/money'
import type { PayMode } from '@shared/billing'
import { audit } from './auth'
import { alterationConfig, checkJobInput, ensureServiceVariant, insertJob } from './altcore'
import { checkApprover } from './approval'
import { requireRole, type Actor } from './session'
import { getSetting } from './settings'
import { receiptText, receiptWidth } from '@shared/receipt'
import { addMove, stockOf } from './stock'
import { bunchProblem, bunchSerials, findBunch, findPiece, freeSerials, heldSerials, isTracked, movePieces, packedBunchOf, pieceProblem, resolveSticker, takeFree } from './serials'
import { SERIAL_MSG } from '@shared/serials'
import { assertCanSell } from './licence'
import { coinCfg, coinBalance, liveBalance, recordSale } from './coins'
import { coinPaise, maxCoinsFor } from '@shared/coins'
import { garmentOf } from '@shared/garments'

const SELLERS = ['owner', 'manager', 'cashier'] as const

/* ---------- items ---------- */

const SELL = `SELECT v.id,p.name,v.colour,v.size,v.barcode,v.mrp,v.sale_price AS price,COALESCE(s.qty,0) AS stock,
              CASE WHEN p.gst_rate IS NOT NULL THEN 'fixed' ELSE c.gst_mode END AS mode,COALESCE(p.gst_rate,c.gst_rate) AS rate,c.hsn,p.track_serials AS tracked,c.icon AS icon,c.name AS catName,p.disc_kind AS discKind,p.disc_value AS discValue
  FROM variants v JOIN products p ON p.id=v.product_id JOIN categories c ON c.id=p.category_id
  LEFT JOIN v_stock s ON s.variant_id=v.id WHERE p.active=1 AND c.is_service=0`

interface SellRow { id: string; name: string; colour: string; size: string; barcode: string; mrp: number; price: number; stock: number; mode: 'auto' | 'fixed' | 'exempt'; rate: number; hsn: string; tracked: number; icon: string; catName: string; discKind: string; discValue: number }
const toSellable = (r: SellRow): SellableVariant => ({
  id: r.id, name: r.name, colour: r.colour, size: r.size, label: variantLabel(r.name, r.colour, r.size), barcode: r.barcode,
  mrp: r.mrp, price: r.price, offer: mrpOffer(r.mrp, r.price, r.discKind, r.discValue), stock: r.stock, gst: { mode: r.mode, rate: r.rate }, tracked: !!r.tracked, icon: garmentOf(r.icon, r.catName)
})

/**
 * A scanned sticker (barcode + serial) → the piece, checked against the rules: known serial, in stock, not in a held
 * bill, not already on this bill. Returns null when the code is not a sticker code, so the screen falls back to the
 * normal barcode / name search. `inBill` = the pieces already on the bill being made.
 */
export function scanPiece(code: string, inBill: { variantId: string; serial: string }[]): ScannedPiece | null {
  requireRole(...SELLERS)
  const s = resolveSticker(code)
  if (!s) return null
  const v = sellableByIds([s.variantId])[0]
  if (!v || !v.tracked) return null // not a serial item: the plain barcode search handles it
  const piece = findPiece(s.variantId, s.serial)
  if (piece && inBill.some((p) => p.variantId === s.variantId && p.serial === s.serial)) throw new Error(SERIAL_MSG.already)
  const bad = pieceProblem(piece)
  if (bad) throw new Error(bad)
  if (piece && packedBunchOf(piece)) throw new Error(SERIAL_MSG.inBunch)
  return { variant: v, serial: s.serial }
}

/**
 * A plain barcode of an item with serial numbers (no serial on the sticker, e.g. an old sticker): the next free single piece
 * goes on the bill. `inBill` = pieces already on this bill. The serial sold may not be the one on the piece in the customer's
 * hand, but the stock stays exact.
 */
export function pickPiece(variantId: string, inBill: { variantId: string; serial: string }[]): ScannedPiece {
  requireRole(...SELLERS)
  const v = sellableByIds([variantId])[0]
  if (!v || !v.tracked) throw new Error('This item does not use serial numbers.')
  const next = freeSerials(variantId, inBill.filter((p) => p.variantId === variantId).map((p) => p.serial))[0]
  if (!next) throw new Error(v.stock > 0 ? `No free piece of ${v.label} is left (the rest are on a bill, on hold or in a bunch).` : `${v.label} is out of stock.`)
  return { variant: v, serial: next }
}

/**
 * A scanned bunch barcode (made in Add product or Stock in) → the whole bunch: its variant and the serials of every piece in
 * it. The bunch is sold as one line with that quantity. null = not a bunch code. `inBill` = pieces already on this bill.
 */
export function scanBunch(code: string, inBill: { variantId: string; serial: string }[]): BunchScan | null {
  requireRole(...SELLERS)
  const b = findBunch(code)
  if (!b) return null
  const serials = bunchSerials(b)
  if (serials.length && serials.every((x) => inBill.some((p) => p.variantId === b.variantId && p.serial === x))) throw new Error(SERIAL_MSG.already)
  const bad = bunchProblem(b)
  if (bad) throw new Error(bad)
  const v = sellableByIds([b.variantId])[0]
  if (!v) throw new Error(SERIAL_MSG.bunchNotFree)
  return { code: b.code, variant: v, serials }
}

/** A scanned barcode (ours or the brand's) wins; otherwise a name/brand/category/colour/size search. */
export function sellableSearch(q: string): SellableVariant[] {
  requireRole(...SELLERS)
  q = q.trim()
  if (!q) return []
  const db = getDb()
  const exact = db.prepare(`${SELL} AND v.active=1 AND (v.barcode=? OR v.brand_barcode=?)`).all(q, q) as SellRow[]
  if (exact.length) return exact.map(toSellable)
  const m = likeAll(q, ['p.name', 'p.internal_name', 'p.brand', 'c.name', 'v.colour', 'v.size', 'v.barcode'])
  return (db.prepare(`${SELL} AND v.active=1 AND ${m.sql} ORDER BY p.name, v.rowid LIMIT 8`).all(...m.args) as SellRow[]).map(toSellable)
}

/** Names of archived products that match what was typed, so the screen can say "it is archived" instead of "not found". */
export function archivedMatches(q: string): string[] {
  requireRole(...SELLERS)
  q = q.trim()
  if (!q) return []
  const like = `%${q}%`
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT p.name FROM products p JOIN variants v ON v.product_id=p.id
       WHERE p.active=0 AND (p.name LIKE ? OR p.internal_name || ' ' || p.brand LIKE ? OR v.barcode=? OR v.brand_barcode=?) ORDER BY p.name LIMIT 3`
    )
    .all(like, like, q, q) as { name: string }[]
  return rows.map((r) => r.name)
}

export function sellableByIds(ids: string[]): SellableVariant[] {
  requireRole(...SELLERS)
  if (!ids.length) return []
  const rows = getDb().prepare(`${SELL} AND v.id IN (${ids.map(() => '?').join(',')})`).all(...ids) as SellRow[]
  return rows.map(toSellable)
}

/* ---------- context and the working day ---------- */

const SHOP_DEFAULTS: ShopInfo = { name: 'Your Shop', address: '', phone: '', gstin: '', policy: 'Exchange within 7 days with this bill. No cash refund on sale items.', footer: 'Thank you! Visit again.' }

const shopInfo = (): ShopInfo => {
  const r = getSetting<{ width?: ShopInfo['width']; review?: string; footer?: string; policy?: string }>('receipt', {})
  const shop = { ...SHOP_DEFAULTS, ...getSetting<Partial<ShopInfo>>('shop', {}) }
  return { ...shop, footer: r.footer ?? shop.footer, policy: r.policy ?? shop.policy, width: r.width === '58 mm' ? '58 mm' : '80 mm', review: r.review ?? '' }
}
const counterCode = (): string => getSetting('counter', 'C1')

export function openSessionRow(): { id: string; opening: number; openedAt: string } | undefined {
  return getDb()
    .prepare("SELECT id,opening_cash AS opening,opened_at AS openedAt FROM day_sessions WHERE status='open' AND counter=? ORDER BY opened_at DESC LIMIT 1")
    .get(counterCode()) as { id: string; opening: number; openedAt: string } | undefined
}

export function billingContext(): BillingContext {
  const actor = requireRole(...SELLERS)
  const db = getDb()
  const me = db.prepare('SELECT max_discount_pct AS m FROM staff WHERE id=?').get(actor.id) as { m: number }
  return {
    gstScheme: getSetting<GstScheme>('gst_scheme', 'regular'),
    session: openSessionRow() ?? null,
    salespeople: db.prepare('SELECT id,name FROM staff WHERE active=1 ORDER BY rowid').all() as { id: string; name: string }[],
    approvers: db.prepare("SELECT id,name,role FROM staff WHERE active=1 AND role IN ('owner','manager') ORDER BY rowid").all() as BillingContext['approvers'],
    maxDiscountPct: me.m,
    actorRole: actor.role,
    meId: actor.id,
    shop: shopInfo(),
    coins: coinCfg()
  }
}

export function openDay(openingCash: number): { id: string } {
  const actor = requireRole(...SELLERS)
  if (!Number.isInteger(openingCash) || openingCash < 0) throw new Error('Enter the cash in the drawer (0 or more).')
  if (openSessionRow()) throw new Error('The day is already started.')
  const id = randomUUID()
  getDb()
    .prepare("INSERT INTO day_sessions (id,counter,date,status,opening_cash,opened_by,opened_at) VALUES (?,?,?, 'open',?,?,?)")
    .run(id, counterCode(), localDate(), openingCash, actor.id, new Date().toISOString())
  audit(actor.id, 'day_open', { id, openingCash })
  return { id }
}

/* ---------- approvals ---------- */

/** Only discounts need approval. Owner and manager are not limited; others need one of them to approve. */
function approvalReasons(actor: Actor, maxPct: number, discountPct: number): string[] {
  if (actor.role === 'owner' || actor.role === 'manager') return []
  return discountPct > maxPct ? [`Discount ${discountPct}% is more than your limit of ${maxPct}%.`] : []
}

/* ---------- the bill ---------- */

export function nextBillNo(): string {
  const fy = fyOf()
  const r = getDb()
    .prepare('INSERT INTO bill_counters (counter,fy,next) VALUES (?,?,2) ON CONFLICT(counter,fy) DO UPDATE SET next=next+1 RETURNING next')
    .get(counterCode(), fy) as { next: number }
  return `${counterCode()}/${fy}/${String(r.next - 1).padStart(4, '0')}`
}

/**
 * Everything below is recomputed here from the database (prices, GST, stock): the screen only says
 * what was scanned, how much discount, and how it was paid. One transaction: bill, lines, payments, stock.
 */
export interface BillInternals {
  /**
   * Exchange: given the bill total, says how much of it is covered by the returned goods (a credit_note payment
   * with no note behind it) and how the rest is paid. Replaces `input.payments`.
   */
  settle?: (grand: Paise) => { credit: Paise; payments: { mode: PayMode; amount: Paise }[] }
  /** extra service lines (an alteration charge collected at pickup): GST-inclusive charge and the GST % kept on the job */
  services?: { price: Paise; rate: number }[]
}

const SERVICE = '__service'

export function createBill(input: NewBillInput, internals: BillInternals = {}): BillDto {
  const actor = requireRole(...SELLERS)
  assertCanSell() // an expired licence is read-only
  const db = getDb()
  const session = openSessionRow()
  if (!session) throw new Error('Start the day first: enter the opening cash.')
  const cfg = alterationConfig()
  const alts = input.alterations ?? []
  const services = [...alts.filter((a) => a.mode === 'bill' && a.charge > 0).map((a) => ({ price: a.charge, rate: cfg.rate })), ...(internals.services ?? [])]
  if (!input.lines.length && !services.length) throw new Error('Add at least one item.')

  const want = new Map<string, { qty: number; disc: number }>()
  const serialsOf = new Map<string, string[]>() // tracked items: every serial on the bill
  const bunchesIn: { code: string; id: number; variantId: string; serials: string[] }[] = []
  for (const l of input.lines) {
    if (!Number.isInteger(l.qty) || l.qty <= 0) throw new Error('Quantities must be whole numbers above zero.')
    if (!Number.isInteger(l.disc) || l.disc < 0) throw new Error('Discount cannot be negative.')
    if (isTracked(l.variantId)) {
      // serial numbers: the pieces sold are exactly the serials on the line, never just a number
      const s = l.serials ?? []
      if (!s.length || s.length !== l.qty) throw new Error('Scan the sticker of every piece: this item uses serial numbers.')
      serialsOf.set(l.variantId, [...(serialsOf.get(l.variantId) ?? []), ...s])
      if (l.bunch) {
        // a bunch made earlier (Add product / Stock in) is sold whole: its code, variant and exact pieces must match
        const b = findBunch(l.bunch)
        if (!b || b.variantId !== l.variantId) throw new Error(SERIAL_MSG.bunchNotFree)
        if (bunchesIn.some((x) => x.code === l.bunch)) throw new Error(SERIAL_MSG.already)
        const bad = bunchProblem(b)
        if (bad) throw new Error(bad)
        const mine = bunchSerials(b)
        if (mine.length !== s.length || mine.some((x) => !s.includes(x))) throw new Error(SERIAL_MSG.bunchNotFree)
        bunchesIn.push({ code: b.code, id: b.id, variantId: l.variantId, serials: s })
      }
    } else if (l.serials?.length || l.bunch) throw new Error('This item does not use serial numbers.')
    const w = want.get(l.variantId) ?? { qty: 0, disc: 0 }
    want.set(l.variantId, { qty: w.qty + l.qty, disc: w.disc + l.disc })
  }
  if (!Number.isInteger(input.billDisc) || input.billDisc < 0) throw new Error('Discount cannot be negative.')
  if (alts.length) {
    if (!input.customerId) throw new Error('Add the customer first: the tailor tag and the ready message need their mobile.')
    if (new Set(alts.map((a) => a.variantId)).size !== alts.length) throw new Error('Only one alteration per item on a bill.')
    for (const a of alts) {
      if (!want.has(a.variantId)) throw new Error('An alteration is for an item that is not on this bill.')
      if (!['bill', 'pickup'].includes(a.mode)) throw new Error('Choose how the alteration charge is paid.')
      checkJobInput(a)
    }
  }

  const items = new Map(sellableByIds([...want.keys()]).map((v) => [v.id, v]))
  // the pieces must exist, be in stock and not sit in a held bill (checked again here: the screen is never trusted)
  const pieces = new Map<string, ReturnType<typeof takeFree>>()
  for (const [vid, serials] of serialsOf) pieces.set(vid, takeFree(vid, serials))
  // a piece packed in a whole bunch is sold with its bunch, never alone
  const inBunchLines = new Set(bunchesIn.flatMap((b) => b.serials.map((x) => b.variantId + '|' + x)))
  for (const ps of pieces.values()) for (const p of ps) if (!inBunchLines.has(p.variantId + '|' + p.serial) && packedBunchOf(p)) throw new Error(`${SERIAL_MSG.inBunch} (serial ${p.serial}).`)
  const scheme = getSetting<GstScheme>('gst_scheme', 'regular')
  const calcLines: CalcLineInput[] = []
  for (const [id, w] of want) {
    const v = items.get(id)
    if (!v) throw new Error('An item on this bill is no longer available.')
    if (w.disc > v.price * w.qty) throw new Error(`Discount on ${v.label} is more than its price.`)
    // Nothing can be sold without stock. Not even with an approval: fix the stock first (Stock in / Adjust).
    const have = stockOf(id)
    if (have <= 0) throw new Error(`${v.label} is out of stock.`)
    if (have < w.qty) throw new Error(`Only ${have} of ${v.label} in stock.`)
    calcLines.push({ variantId: id, qty: w.qty, price: v.price, disc: w.disc, gst: v.gst })
  }
  for (const sv of services) calcLines.push({ variantId: SERVICE, qty: 1, price: sv.price, gst: { mode: 'fixed', rate: sv.rate } })
  let c = calc(scheme, calcLines, input.billDisc)

  if (input.customerId && !db.prepare('SELECT 1 FROM customers WHERE id=? AND deleted_at IS NULL').get(input.customerId)) throw new Error('Customer not found.')

  // Coins: the customer's balance and the shop's max % of the bill limit what can be spent.
  const coinsUsed = input.coinsUsed ?? 0
  if (!Number.isInteger(coinsUsed) || coinsUsed < 0) throw new Error('Coins must be a whole number.')
  if (coinsUsed > 0) {
    const cfg = coinCfg()
    if (!cfg.on) throw new Error('Coins are switched off in Settings.')
    if (!input.customerId) throw new Error('Coins can only be used when the customer is on the bill.')
    const most = maxCoinsFor(c.grand, liveBalance(input.customerId), cfg)
    if (coinsUsed > most) throw new Error(most > 0 ? `This bill can use at most ${most} coins.` : 'This customer has no coins to use on this bill.')
    c = calc(scheme, calcLines, input.billDisc, coinsUsed * coinPaise(cfg))
  }
  const salesBy = input.salesBy && db.prepare('SELECT 1 FROM staff WHERE id=? AND active=1').get(input.salesBy) ? input.salesBy : actor.id

  const maxPct = (db.prepare('SELECT max_discount_pct AS m FROM staff WHERE id=?').get(actor.id) as { m: number }).m
  const discountPct = c.subtotal ? Math.round((c.discount / c.subtotal) * 100) : 0
  const reasons = approvalReasons(actor, maxPct, discountPct)
  const approvedBy = reasons.length ? checkApprover(input.approval) : null

  const at = new Date().toISOString()
  let payments = input.payments
  let exchangeCredit = 0
  if (internals.settle) {
    const s = internals.settle(c.grand)
    payments = s.payments
    exchangeCredit = s.credit
  }
  let paid = exchangeCredit
  for (const p of payments) {
    if (!['cash', 'upi', 'card'].includes(p.mode) || !Number.isInteger(p.amount) || p.amount <= 0) throw new Error('Check the payment amounts.')
    paid += p.amount
  }
  // Credit notes: owner, balance and expiry are checked here (a note stops working after its expiry date).
  const notes = (input.creditNotes ?? []).filter((n) => n.amount > 0)
  if (notes.length) {
    if (!input.customerId) throw new Error('A credit note can only be used when the customer is on the bill.')
    if (new Set(notes.map((n) => n.id)).size !== notes.length) throw new Error('Check the credit note amounts.')
    for (const n of notes) {
      const cn = db.prepare('SELECT customer_id AS cust,balance,expires_at AS exp FROM credit_notes WHERE id=?').get(n.id) as { cust: string | null; balance: number; exp: string } | undefined
      if (!cn || cn.cust !== input.customerId) throw new Error('That credit note does not belong to this customer.')
      if (cn.exp < at) throw new Error(`This credit note expired on ${new Date(cn.exp).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}.`)
      if (!Number.isInteger(n.amount) || n.amount > cn.balance) throw new Error('The credit note amount is more than its balance.')
      paid += n.amount
    }
  }
  const unpaid = input.unpaid ?? 0
  if (!Number.isInteger(unpaid) || unpaid < 0) throw new Error('Check the unpaid amount.')
  if (unpaid > 0 && !input.customerId) throw new Error('Choose the customer who will pay later.')
  if (paid + unpaid !== c.grand) throw new Error('The payments must add up to the bill total.')

  const id = randomUUID()
  let no = ''
  db.transaction(() => {
    no = nextBillNo()
    db.prepare(
      `INSERT INTO bills (id,no,type,status,customer_id,staff_id,sales_by,session_id,at,subtotal,discount,taxable,cgst,sgst,round_off,grand,tax_included)
       VALUES (?,?,'sale','completed',?,?,?,?,?,?,?,?,?,?,?,?,1)`
    ).run(id, no, input.customerId, actor.id, salesBy, session.id, at, c.subtotal, c.discount, c.taxable, c.cgst, c.sgst, 0, c.grand) // round_off: only older bills have one
    if (input.customerId) {
      const earned = recordSale(input.customerId, id, coinsUsed, c.grand, at)
      db.prepare('UPDATE bills SET coins_used=?,coins_earned=? WHERE id=?').run(coinsUsed, earned, id)
    }

    const insLine = db.prepare(
      `INSERT INTO bill_lines (bill_id,variant_id,name,size,colour,hsn,qty,mrp,price,discount,taxable,gst_rate,cgst,sgst,total,item_disc,offer_percent)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    )
    for (const l of c.lines) {
      if (l.variantId === SERVICE) {
        const sv = ensureServiceVariant()
        insLine.run(id, sv.variantId, 'Alteration charge', '—', 'Service', sv.hsn, 1, l.price, l.price, (l.disc ?? 0) + l.share, l.taxable, l.rate, l.cgst, l.sgst, l.total, l.disc ?? 0, 0)
        continue // a service: no stock
      }
      const v = items.get(l.variantId)!
      const hsn = (db.prepare('SELECT c.hsn FROM variants v JOIN products p ON p.id=v.product_id JOIN categories c ON c.id=p.category_id WHERE v.id=?').get(l.variantId) as { hsn: string }).hsn
      insLine.run(id, l.variantId, v.name, v.size, v.colour, hsn, l.qty, v.mrp, v.price, (l.disc ?? 0) + l.share, l.taxable, l.rate, l.cgst, l.sgst, l.total, l.disc ?? 0, v.offer?.percent ?? 0)
      addMove({ variantId: l.variantId, qty: -l.qty, type: 'sale', ref: no, staffId: actor.id, at })
      // serial numbers: each piece sold is marked sold and linked to this bill (a bunch links its pieces to the bunch too)
      const mine = pieces.get(l.variantId)
      if (mine) {
        const bunched = new Map<string, number>()
        for (const b of bunchesIn.filter((x) => x.variantId === l.variantId)) {
          db.prepare('UPDATE bunches SET bill_id=? WHERE id=?').run(id, b.id) // the bunch is sold: it stays on record with its bill
          for (const s of b.serials) bunched.set(s, b.id)
        }
        for (const p of mine) movePieces([p.id], 'sold', 'sold', { ref: no, staffId: actor.id, at, billId: id, bunchId: bunched.get(p.serial) ?? null })
      }
    }
    const insPay = db.prepare('INSERT INTO payments (bill_id,mode,amount) VALUES (?,?,?)')
    for (const p of payments) insPay.run(id, p.mode, p.amount)
    if (exchangeCredit > 0) db.prepare("INSERT INTO payments (bill_id,mode,amount) VALUES (?,'credit_note',?)").run(id, exchangeCredit)
    for (const n of notes) {
      db.prepare("INSERT INTO payments (bill_id,mode,amount,credit_note_id) VALUES (?,'credit_note',?,?)").run(id, n.amount, n.id)
      db.prepare('UPDATE credit_notes SET balance=balance-? WHERE id=?').run(n.amount, n.id)
    }
    for (const a of alts) {
      const job = insertJob({
        billId: id, customerId: input.customerId!, variantId: a.variantId, item: items.get(a.variantId)!.label, work: a.work, notes: a.notes.trim(), tailorId: a.tailorId,
        dueAt: a.dueAt, charge: a.charge, chargeMode: a.charge > 0 ? a.mode : 'free', paid: a.charge === 0 || a.mode === 'bill', gstRate: cfg.rate, staffId: actor.id
      })
      audit(actor.id, 'alteration_new', { no: job.no, bill: no })
    }
    if (approvedBy) audit(actor.id, 'approve', { bill: no, approvedBy, reasons })
  })()
  return getBill(id)
}

export function getBill(id: string): BillDto {
  requireRole(...SELLERS)
  const db = getDb()
  const b = db
    .prepare(
      `SELECT b.id,b.no,b.type,b.status,b.at,b.subtotal,b.discount,b.taxable,b.cgst,b.sgst,b.round_off AS roundOff,b.grand,b.tax_included AS taxIncluded,
              b.coins_used AS coinsUsed,b.coins_earned AS coinsEarned,b.customer_id AS custId,
              s.name AS staffName,CASE WHEN s.phone='' AND s.role='owner' THEN ? ELSE s.phone END AS staffPhone,c.name AS cName,c.mobile AS cMobile,c.gstin AS cGstin,c.wa_consent AS cWa
       FROM bills b JOIN staff s ON s.id=b.staff_id LEFT JOIN customers c ON c.id=b.customer_id WHERE b.id=?`
    )
    .get(getSetting<string>('owner_mobile', ''), id) as (Omit<BillDto, 'customer' | 'due' | 'lines' | 'payments' | 'alterations' | 'coinValue' | 'coinBalance' | 'gstAdded'> & { taxIncluded: number; custId: string | null; cWa: number | null; cName: string | null; cMobile: string | null; cGstin: string | null }) | undefined
  if (!b) throw new Error('Bill not found.')
  const { cName, cMobile, cGstin, cWa, custId, taxIncluded, ...rest } = b
  const lines = (db.prepare(
    `SELECT name,colour,size,qty,mrp,price,gst_rate AS rate,total,hsn,item_disc AS itemDisc,offer_percent AS offerPercent,cgst+sgst AS tax,
            EXISTS (SELECT 1 FROM variants v JOIN products p ON p.id=v.product_id JOIN categories c ON c.id=p.category_id WHERE v.id=l.variant_id AND c.is_service=1) AS service
     FROM bill_lines l WHERE bill_id=? ORDER BY id`
  ).all(id) as (Omit<BillDto['lines'][number], 'service'> & { tax: number; service: number })[])
  // older sale bills added GST on top of every item, but not of an alteration charge (it always included its GST)
  const gstAdded = b.type === 'sale' && !taxIncluded ? lines.reduce((a, l) => a + (l.service ? 0 : l.tax), 0) : 0
  return {
    ...rest,
    gstAdded,
    // what the coins were worth on this bill: total = subtotal − discount − coins (+ GST added on old bills, which could also round the total)
    ...(b.coinsUsed ? { coinValue: b.subtotal - b.discount + gstAdded - b.grand + b.roundOff } : {}),
    ...(custId && b.type === 'sale' ? { coinBalance: coinBalance(custId) } : {}),
    customer: cName ? { name: cName, mobile: cMobile, gstin: cGstin, waConsent: !!cWa } : null,
    lines: lines.map(({ tax: _tax, service, ...l }) => ({ ...l, service: !!service })),
    payments: db.prepare('SELECT mode,amount FROM payments WHERE bill_id=? ORDER BY id').all(id) as BillDto['payments'],
    due: dueOf(id),
    alterations: (db.prepare('SELECT id,no,work,due_at AS dueAt FROM alterations WHERE bill_id=? ORDER BY rowid').all(id) as { id: string; no: string; work: string; dueAt: string }[]).map((a) => ({ ...a, work: a.work.split(', ') }))
  }
}

/** The receipt exactly as the screen shows it, for the main process to print. */
export function receiptTextFor(billId: string, copy = false): { text: string; width: number } {
  const shop = shopInfo()
  return { text: receiptText(getBill(billId), shop, getSetting<GstScheme>('gst_scheme', 'regular'), copy), width: receiptWidth(shop) }
}

/* ---------- held bills ---------- */

export function holdBill(payload: HeldPayload): void {
  const actor = requireRole(...SELLERS)
  if (!payload.lines.length) throw new Error('Nothing to hold.')
  // a held bill keeps its pieces reserved: they must still be free now
  for (const l of payload.lines) if (l.serials?.length) takeFree(l.variantId, l.serials)
  getDb().prepare('INSERT INTO held_bills (id,staff_id,payload,at) VALUES (?,?,?,?)').run(randomUUID(), actor.id, JSON.stringify(payload), new Date().toISOString())
}

export function listHeld(): HeldBillDto[] {
  requireRole(...SELLERS)
  const rows = getDb()
    .prepare('SELECT h.id,h.at,h.payload,COALESCE(s.name,\'\') AS staffName FROM held_bills h LEFT JOIN staff s ON s.id=h.staff_id ORDER BY h.at DESC, h.rowid DESC')
    .all() as { id: string; at: string; payload: string; staffName: string }[]
  const db = getDb()
  const cust = db.prepare('SELECT name,mobile FROM customers WHERE id=?')
  const item = db.prepare("SELECT p.name || ' · ' || v.colour || ' · ' || v.size AS label FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=?")
  return rows.map((r) => {
    const p = JSON.parse(r.payload) as HeldPayload
    const c = p.customerId ? (cust.get(p.customerId) as { name: string; mobile: string } | undefined) : undefined
    const itemNames = p.lines.map((l) => {
      const label = (item.get(l.variantId) as { label: string } | undefined)?.label ?? 'Item no longer sold'
      return l.qty > 1 ? `${label} × ${l.qty}` : label
    })
    return { id: r.id, at: r.at, staffName: r.staffName, items: p.lines.length, customerName: c?.name ?? null, customerMobile: c?.mobile ?? p.customerMobile ?? null, itemNames }
  })
}

/**
 * Takes the bill back out of the held list. Its pieces are no longer reserved, so each serial is checked again:
 * a piece that is no longer in stock is dropped (and a bunch that lost a piece is dropped whole), with a note.
 */
export function resumeHeld(id: string): HeldPayload & { notes: string[] } {
  requireRole(...SELLERS)
  const r = getDb().prepare('SELECT payload FROM held_bills WHERE id=?').get(id) as { payload: string } | undefined
  if (!r) throw new Error('That held bill is no longer there.')
  const payload = JSON.parse(r.payload) as HeldPayload
  const notes: string[] = []
  getDb().transaction(() => {
    getDb().prepare('DELETE FROM held_bills WHERE id=?').run(id)
    const held = heldSerials() // other held bills
    const lines: HeldPayload['lines'] = []
    for (const l of payload.lines) {
      if (!l.serials?.length) { lines.push(l); continue }
      const ok = l.serials.filter((s) => !pieceProblem(findPiece(l.variantId, s), held))
      if (ok.length === l.serials.length) { lines.push(l); continue }
      if (l.bunch) { notes.push('a bunch was removed because some of its pieces are no longer free'); continue }
      if (ok.length) lines.push({ ...l, serials: ok, qty: ok.length })
      notes.push(`${l.serials.length - ok.length} piece(s) that are no longer in stock were removed`)
    }
    payload.lines = lines
  })()
  return { ...payload, notes }
}
