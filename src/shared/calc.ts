import type { Paise } from './money'
import type { GstRule, GstScheme } from './types'

/** Clothing threshold: up to Rs 2,500 per piece is 5%, above is 18%. Confirm with the CA before go-live. */
export const APPAREL_THRESHOLD: Paise = 250_000

export interface CalcLineInput {
  variantId: string
  qty: number
  /** unit selling price, GST included */
  price: Paise
  /** line discount in paise (total for the line) */
  disc?: Paise
  gst: GstRule
}

export interface CalcLine extends CalcLineInput {
  /** share of bill discount + coins allocated to this line */
  share: Paise
  rate: number
  taxable: Paise
  cgst: Paise
  sgst: Paise
  /** what the customer pays for the line (price after discounts, GST included) = taxable + cgst + sgst */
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
  grand: Paise
  qty: number
}

/** `unitPrice` = what one piece sells for, GST included. */
export function gstRate(scheme: GstScheme, rule: GstRule, unitPrice: Paise): number {
  if (scheme !== 'regular') return 0
  if (rule.mode === 'exempt') return 0
  if (rule.mode === 'fixed') return rule.rate
  // the threshold is on the value before GST: the price with 5% taken out of it
  return unitPrice * 100 <= APPAREL_THRESHOLD * 105 ? 5 : 18
}

/**
 * Prices include GST. Bill discount and coin value are spread over the lines in proportion to their value (last line takes
 * the remainder so the parts always add up). The customer pays what is left; the GST inside it is worked out for the invoice:
 * ₹2,499 at 18% → CGST ₹190.60 + SGST ₹190.60 inside it. CGST and SGST are always equal. The total is not rounded.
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
    const total = (gross[i] ?? 0) - share
    const rate = gstRate(scheme, l.gst, l.qty ? total / l.qty : 0)
    const half = Math.round((total * rate) / (2 * (100 + rate)))
    return { ...l, share, rate, taxable: total - 2 * half, cgst: half, sgst: half, total }
  })

  const sum = (f: (l: CalcLine) => number) => out.reduce((a, l) => a + f(l), 0)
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
    grand: sum((l) => l.total),
    qty: lines.reduce((a, l) => a + l.qty, 0)
  }
}
