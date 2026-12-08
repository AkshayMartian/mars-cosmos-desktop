import { describe, expect, it } from 'vitest'
import { calc } from './calc'
import { ean13, storeBarcode } from './barcode'
import { formatRupees, toPaise } from './money'

const auto = { mode: 'auto', rate: 0 } as const
const line = (price: number, qty = 1, disc = 0) => ({
  variantId: 'v', qty, price: toPaise(price), disc: toPaise(disc), gst: auto
})

describe('calc', () => {
  it('takes 5% GST out of the price of a shirt under Rs 2,500: the customer pays the price', () => {
    const r = calc('regular', [line(1499)])
    expect(r.lines[0]!.rate).toBe(5)
    expect(r.grand).toBe(149_900)
    expect([r.taxable, r.cgst, r.sgst]).toEqual([142_762, 3_569, 3_569])
  })

  it('takes 18% out of Rs 2,499 at a fixed 18%, in two equal halves', () => {
    const r = calc('regular', [{ ...line(2499), gst: { mode: 'fixed', rate: 18 } }])
    expect(r.grand).toBe(249_900)
    expect([r.taxable, r.cgst, r.sgst]).toEqual([211_780, 19_060, 19_060])
  })

  it('picks the clothing rate from the value before GST: up to Rs 2,625 is 5%', () => {
    expect(calc('regular', [line(2625)]).lines[0]!.rate).toBe(5)
    expect(calc('regular', [line(2626)]).lines[0]!.rate).toBe(18)
  })

  it('uses 18% above Rs 2,500 per piece', () => {
    expect(calc('regular', [line(2799)]).lines[0]!.rate).toBe(18)
  })

  it('charges no GST for composition and unregistered shops', () => {
    expect(calc('composition', [line(1499)]).cgst).toBe(0)
    expect(calc('unregistered', [line(1499)]).lines[0]!.rate).toBe(0)
  })

  it('spreads bill discount so the parts add up exactly', () => {
    const r = calc('regular', [line(1499), line(899, 2), line(799)], toPaise(333))
    expect(r.lines.reduce((a, l) => a + l.share, 0)).toBe(toPaise(333))
    expect(r.lines.reduce((a, l) => a + l.total, 0)).toBe(r.grand)
    expect(r.taxable + r.cgst + r.sgst).toBe(r.grand)
    expect(r.grand).toBe(toPaise(1499 + 899 * 2 + 799 - 333))
    expect(r.cgst).toBe(r.sgst)
  })

  it('does not round the bill to the rupee', () => {
    expect(calc('unregistered', [{ ...line(0), price: 9_950 }]).grand).toBe(9_950)
  })

  it('never lets discount push a bill below zero', () => {
    expect(calc('regular', [line(100)], toPaise(500)).grand).toBe(0)
  })
})

describe('helpers', () => {
  it('formats rupees in Indian grouping', () => {
    expect(formatRupees(toPaise(123456))).toBe('₹1,23,456')
    expect(formatRupees(9_950)).toBe('₹99.50')
  })
  it('makes valid EAN-13 codes', () => {
    expect(ean13('590123412345')).toBe('5901234123457')
    expect(storeBarcode(1)).toHaveLength(13)
    expect(storeBarcode(1).startsWith('200')).toBe(true)
  })
})
