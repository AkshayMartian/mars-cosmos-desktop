import { roundToRupee, type Paise } from './money'
import type { GstRule, GstScheme } from './types'

/** Clothing threshold: up to Rs 2,500 per piece is 5%, above is 18%. Confirm with the CA before go-live. */
export const APPAREL_THRESHOLD: Paise = 250_000

export interface CalcLineInput {
  variantId: string
  qty: number
  /** unit selling price, before GST (GST is added on top) */
  price: Paise
  /** line discount in paise (total for the line) */
  disc?: Paise
  gst: GstRule
  /** the price already includes GST (alteration charges: the amount the customer is told); GST is taken out of it instead of added */
  inclusive?: boolean
}

export interface CalcLine extends CalcLineInput {
  /** share of bill discount + coins allocated to this line */
  share: Paise
  /** the line after discounts, before GST (= taxable value) */
  net: Paise
  rate: number
  taxable: Paise
  cgst: Paise
  sgst: Paise
  /** what the customer pays for the line: net + GST */
  total: Paise
}

export interface CalcResult {
  lines: CalcLine[]
  subtotal: Paise
  lineDisc: Paise
  billDisc: Paise
  coinValue: Paise
  discount: Paise
  taxable: Paise
  cgst: Paise
  sgst: Paise
  roundOff: Paise
  grand: Paise
  qty: number
}

export function gstRate(scheme: GstScheme, rule: GstRule, unitNet: Paise): number {
  if (scheme !== 'regular') return 0
  if (rule.mode === 'exempt') return 0
  if (rule.mode === 'fixed') return rule.rate
  return unitNet <= APPAREL_THRESHOLD ? 5 : 18
}

/**
 * Prices are before GST. Bill discount and coin value are spread over the lines in
 * proportion to their value (last line takes the remainder so the parts always add up),
 * then GST is added on top of each line's net (lines marked inclusive, i.e. alteration charges, already contain it): ₹2,499 at 18% → GST ₹449.82, the customer pays ₹2,948.82 (₹2,949 after round off).
 */
export function calc(
  scheme: GstScheme,
  lines: CalcLineInput[],
  billDisc: Paise = 0,
  coinValue: Paise = 0
): CalcResult {
  const gross = lines.map((l) => l.price * l.qty - (l.disc ?? 0))
  const grossSum = gross.reduce((a, b) => a + b, 0)
  const extra = Math.min(grossSum, billDisc + coinValue)

  let given = 0
  const out: CalcLine[] = lines.map((l, i) => {
    const share =
      i === lines.length - 1 ? extra - given : Math.round(extra * (grossSum ? (gross[i] ?? 0) / grossSum : 0))
    given += share
    const net = (gross[i] ?? 0) - share
    const rate = gstRate(scheme, l.gst, l.qty ? net / l.qty : 0)
    if (l.inclusive) {
      // the charge already includes GST: the customer pays net, GST is backed out of it
      const taxable = Math.round((net * 100) / (100 + rate))
      const tax = net - taxable
      const cgst = Math.floor(tax / 2)
      return { ...l, share, net: taxable, rate, taxable, cgst, sgst: tax - cgst, total: net }
    }
    const tax = Math.round((net * rate) / 100)
    const cgst = Math.floor(tax / 2)
    return { ...l, share, net, rate, taxable: net, cgst, sgst: tax - cgst, total: net + tax }
  })

  const sum = (f: (l: CalcLine) => number) => out.reduce((a, l) => a + f(l), 0)
  const total = sum((l) => l.total)
  const grand = roundToRupee(total)
  const lineDisc = lines.reduce((a, l) => a + (l.disc ?? 0), 0)

  return {
    lines: out,
    subtotal: lines.reduce((a, l) => a + l.price * l.qty, 0),
    lineDisc,
    billDisc: Math.min(billDisc, grossSum),
    coinValue,
    discount: lineDisc + billDisc,
    taxable: sum((l) => l.taxable),
    cgst: sum((l) => l.cgst),
    sgst: sum((l) => l.sgst),
    roundOff: grand - total,
    grand,
    qty: lines.reduce((a, l) => a + l.qty, 0)
  }
}
