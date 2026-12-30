import type { BillDto, ShopInfo } from './billing'
import { formatPlain, formatRupees, mrpOffer } from './money'
import type { GstScheme } from './types'

/** Characters per line: 36 on an 80 mm receipt, 32 on 58 mm. */
/** Characters per line, like a thermal printer's Font A: 48 on an 80 mm roll, 32 on a 58 mm roll. */
export const receiptWidth = (shop: { width?: string }): number => (shop.width === '58 mm' ? 32 : 48)

/** The bill's discount split into what was taken off items and what was taken off the whole bill. null when the bill is too old to know. */
export function discountParts(b: BillDto): { item: number; bill: number } | null {
  if (b.type !== 'sale' || b.lines.some((l) => l.itemDisc == null)) return null
  const item = b.lines.reduce((a, l) => a + (l.itemDisc ?? 0), 0)
  return { item, bill: Math.max(0, b.discount - item) }
}

/** What was saved against the MRP by each item's own markdown (the "15% off" already baked into its sale price), before the bill's own discount. */
function markdownSaved(b: BillDto): number {
  return b.type === 'sale' ? b.lines.filter((l) => !l.service && l.mrp).reduce((a, l) => a + Math.max(0, l.mrp! - l.price) * l.qty, 0) : 0
}

/**
 * Where the GST goes on a bill: `added` rows are part of the sum above the total (old bills only), `included` rows are
 * the tax already inside the total, shown below it.
 */
export function gstRows(b: BillDto): { added: [string, number][]; included: [string, number][] } {
  const both: [string, number][] = [['CGST', b.cgst], ['SGST', b.sgst]]
  if (b.gstAdded && b.gstAdded === b.cgst + b.sgst) return { added: both, included: [] }
  return { added: b.gstAdded ? [['GST', b.gstAdded]] : [], included: both }
}

export function receiptText(b: BillDto, shop: ShopInfo, scheme: GstScheme, copy = false): string {
  const W = receiptWidth(shop)
  const center = (s: string): string => ' '.repeat(Math.max(0, Math.floor((W - s.length) / 2))) + s
  // a long sentence is broken at spaces so no line is wider than the roll, each line centred
  const wrapC = (t: string): string[] => {
    const rows: string[] = []
    let cur = ''
    for (const w of t.split(/\s+/).filter(Boolean)) {
      if (cur && (cur + ' ' + w).length > W) { rows.push(cur); cur = w } else cur = cur ? cur + ' ' + w : w
    }
    if (cur) rows.push(cur)
    return rows.map(center)
  }
  const lr = (l: string, r: string): string => l + ' '.repeat(Math.max(1, W - l.length - r.length)) + r
  const line = '-'.repeat(W)
  // the first print of a sale (the customer's copy) has the fuller design; a reprint keeps the plain one with DUPLICATE on top
  const first = !copy && b.type === 'sale'
  const heavy = '='.repeat(W)
  const out: string[] = []
  if (copy) out.push(center('** DUPLICATE **'))
  if (first) out.push(heavy)
  out.push(center(shop.name.toUpperCase()))
  if (shop.address) out.push(...wrapC(shop.address))
  if (shop.phone) out.push(center('Ph ' + shop.phone))
  if (scheme === 'regular' && shop.gstin) out.push(center('GSTIN ' + shop.gstin))
  out.push(center(b.type === 'return' ? 'RETURN / CREDIT NOTE' : scheme === 'regular' ? 'TAX INVOICE' : scheme === 'composition' ? 'BILL OF SUPPLY' : 'BILL'), first ? heavy : line)
  out.push(lr('Bill ' + b.no, ''))
  const date = new Date(b.at).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const by = 'Bill by ' + b.staffName
  // on the narrow roll the two do not fit side by side
  out.push(...(date.length + by.length + 1 > W ? [date, by] : [lr(date, by)]))
  // the customer's own name and mobile (the staff member's number is not printed)
  if (b.customer) {
    const mobile = b.customer.mobile ?? ''
    out.push(lr(b.customer.name.slice(0, W - mobile.length - 1), mobile))
  }
  if (b.customer?.gstin && scheme === 'regular') out.push('Buyer GSTIN ' + b.customer.gstin)
  out.push(line)
  for (const l of b.lines) {
    out.push((l.service ? l.name : `${l.name} ${l.colour} ${l.size}`).slice(0, W))
    // the discount on the MRP (already in the price below), said the way the product was given it
    const offer = b.type === 'sale' && l.mrp ? mrpOffer(l.mrp, l.price, 'percent', l.offerPercent ?? 0) : null
    if (offer) {
      const was = `  MRP ${formatPlain(l.mrp!)}`
      const off = offer.kind === 'percent' ? `${offer.percent}% off` : `Flat Rs ${formatPlain(offer.amount).replace(/.00$/, '')} off`
      out.push(...(was.length + off.length + 2 > W ? [was, '  ' + off] : [was + '  ' + off]))
    }
    out.push(lr(`  ${l.qty} x ${formatPlain(l.price)}`, formatPlain(b.type === 'return' ? l.total : l.price * l.qty)))
    if (l.itemDisc && b.type === 'sale') out.push(lr('  Item discount', formatPlain(-l.itemDisc)))
  }
  out.push(line)
  const parts = discountParts(b)
  if (b.type !== 'return' && (b.discount || scheme === 'regular')) out.push(lr('Subtotal', formatPlain(b.subtotal)))
  if (parts) {
    if (parts.item) out.push(lr('Item discounts', formatPlain(-parts.item)))
    if (parts.bill) out.push(lr('Bill discount', formatPlain(-parts.bill)))
  } else if (b.discount) out.push(lr('Discount', formatPlain(-b.discount)))
  if (b.coinsUsed && b.coinValue) out.push(lr(`Coins used (${b.coinsUsed})`, formatPlain(-b.coinValue)))
  const gst = gstRows(b)
  if (scheme === 'regular') for (const [label, amount] of gst.added) if (amount) out.push(lr(label, formatPlain(amount)))
  if (b.roundOff) out.push(lr('Round off', formatPlain(b.roundOff)))
  if (first) out.push(heavy)
  out.push(lr('TOTAL', 'Rs ' + formatPlain(b.grand)))
  if (first) out.push(heavy)
  if (scheme === 'regular') for (const [label, amount] of gst.included) if (amount) out.push(lr(`${label} (included)`, formatPlain(amount)))
  const saved = markdownSaved(b) + b.discount
  if (first && saved > 0) out.push(center('You saved Rs ' + formatPlain(saved) + '!'))
  out.push(line)
  for (const p of b.payments) out.push(lr('Paid ' + p.mode.replace('_', ' ').toUpperCase(), formatPlain(p.amount)))
  if (b.due > 0) out.push(lr('UNPAID (to pay)', 'Rs ' + formatPlain(b.due)))
  out.push(line)
  if (b.customer && b.type === 'sale' && (b.coinsEarned || b.coinsUsed || b.coinBalance)) {
    out.push(lr('Coins earned', String(b.coinsEarned ?? 0)), lr('Coin balance', String(b.coinBalance ?? 0)), line)
  }
  if (b.alterations?.length) {
    out.push('ALTERATION')
    for (const a of b.alterations) out.push(`${a.no}  ${a.work.join(', ')}`, `  Ready: ${new Date(a.dueAt).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`)
    out.push(line)
  }
  if (shop.policy) out.push(...wrapC(shop.policy), '')
  if (shop.footer) out.push(...wrapC(shop.footer))
  if (shop.review && b.type !== 'return') out.push('', center('Review us:'), ...wrapC(shop.review))
  return out.join('\n')
}

/** The WhatsApp message. The shop presses Send; nothing is sent automatically. */
export function whatsappText(b: BillDto, shop: ShopInfo): string {
  const date = new Date(b.at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  return [
    `Hi${b.customer?.name ? ' ' + b.customer.name : ''}, thank you for shopping at ${shop.name}!`,
    `Bill ${b.no} · ${date}`,
    ...b.lines.map((l) => `• ${l.name} ${l.size} × ${l.qty} = ${formatRupees(l.total)}`),
    `Total: ${formatRupees(b.grand)}`,
    b.coinsEarned ? `You earned ${b.coinsEarned} coins. Your coin balance: ${b.coinBalance ?? 0}.` : '',
    shop.policy
  ].filter(Boolean).join('\n')
}
