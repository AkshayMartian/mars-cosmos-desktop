import { beforeEach, describe, expect, it } from 'vitest'
import { getDb, openDb } from '../db'
import { discountParts, receiptText } from '@shared/receipt'
import { billingContext, createBill, getBill, openDay, sellableSearch } from './billing'
import { createProduct, listCategories, updatePrices } from './catalogue'
import { setCurrent } from './session'

const make = (name: string, gstRate?: number | null) => {
  const cat = listCategories().find((c) => c.name === 'Shirts')!.id
  return createProduct({ name, brand: 'Own', categoryId: cat, mrp: 100_000, salePrice: 100_000, cost: 50_000, sizes: ['M'], colours: ['Blue'], opening: { 'Blue|M': 5 }, ...(gstRate !== undefined ? { gstRate } : {}) })
}
const rule = (name: string) => { return sellableSearch(name)[0]!.gst }

beforeEach(() => {
  openDb(':memory:', { sampleTeam: true })
  setCurrent((getDb().prepare("SELECT id FROM staff WHERE role='owner'").get() as { id: string }).id)
})

describe('GST typed on a product', () => {
  it('follows the category when nothing is typed', () => {
    make('Plain')
    expect(rule('Plain').mode).toBe('auto')
  })
  it('a typed rate becomes the product\'s fixed rate in billing, including 0', () => {
    make('Twelve', 12); make('Zero', 0)
    expect(rule('Twelve')).toEqual({ mode: 'fixed', rate: 12 })
    expect(rule('Zero')).toEqual({ mode: 'fixed', rate: 0 })
  })
  it('refuses a rate that is not a whole number from 0 to 28', () => {
    expect(() => make('Bad1', 40)).toThrow(/GST/)
    expect(() => make('Bad2', 5.5)).toThrow(/GST/)
    expect(() => make('Bad3', -1)).toThrow(/GST/)
  })
})

describe('GST on the bill', () => {
  const sell = (name: string, pay: number) => {
    openDay(0)
    const v = sellableSearch(name)[0]!
    return createBill({ lines: [{ variantId: v.id, qty: 1, disc: 0 }], customerId: null, billDisc: 0, salesBy: null, payments: [{ mode: 'cash', amount: pay }] })
  }
  it('the bill line carries the typed GST %, the tax totals follow it, and the receipt prints both', () => {
    make('Twelve', 12)
    const b = sell('Twelve', 100_000) // the price includes 12% GST
    expect(b.lines[0]!.rate).toBe(12)
    expect([b.cgst, b.sgst]).toEqual([5_357, 5_357]) // 1,000 × 12 / 112, in two equal halves
    expect(b.taxable).toBe(89_286)
    expect(b.grand).toBe(100_000)
    const text = receiptText(b, billingContext().shop, 'regular')
    expect(text).toContain('12%')
    expect(text).toContain('CGST')
  })
  it('a product with GST switched off (0%) bills with no tax', () => {
    make('NoTax', 0)
    const b = sell('NoTax', 100_000)
    expect(b.lines[0]!.rate).toBe(0)
    expect(b.cgst + b.sgst).toBe(0)
  })
})

describe('item discount and bill discount are shown apart', () => {
  it('the bill keeps each item discount, and the receipt prints item discounts and the bill discount on their own lines', () => {
    make('Disc Shirt')
    openDay(0)
    const v = sellableSearch('Disc Shirt')[0]!
    // 2 x 1,000 = 2,000; item discount 100; bill discount 50; pays 1,850
    const b = createBill({ lines: [{ variantId: v.id, qty: 2, disc: 10_000 }], customerId: null, billDisc: 5_000, salesBy: null, payments: [{ mode: 'cash', amount: 185_000 }] })
    expect(b.lines[0]!.itemDisc).toBe(10_000)
    expect(b.discount).toBe(15_000)
    const text = receiptText(b, billingContext().shop, 'regular')
    expect(text).toMatch(/Item discount\s+-100\.00/)
    expect(text).toMatch(/Item discounts\s+-100\.00/)
    expect(text).toMatch(/Bill discount\s+-50\.00/)
    expect(text).not.toMatch(/\nDiscount\s/)
    expect(discountParts(b)).toEqual({ item: 10_000, bill: 5_000 })
  })
  it('only a bill discount: no item lines; an old bill (no item figures) keeps the single Discount line', () => {
    make('Disc Two')
    openDay(0)
    const v = sellableSearch('Disc Two')[0]!
    const b = createBill({ lines: [{ variantId: v.id, qty: 1, disc: 0 }], customerId: null, billDisc: 5_000, salesBy: null, payments: [{ mode: 'cash', amount: 95_000 }] })
    const text = receiptText(b, billingContext().shop, 'regular')
    expect(text).toMatch(/Bill discount\s+-50\.00/)
    expect(text).not.toContain('Item discount')
    const old = { ...b, lines: b.lines.map((l) => ({ ...l, itemDisc: null })) }
    expect(receiptText(old, billingContext().shop, 'regular')).toMatch(/\nDiscount\s+-50\.00/)
  })
})

describe('first print vs duplicate', () => {
  it('the first print has the fuller design; a reprint is plain with DUPLICATE on top', () => {
    make('Print Shirt')
    openDay(0)
    const v = sellableSearch('Print Shirt')[0]!
    const b = createBill({ lines: [{ variantId: v.id, qty: 2, disc: 10_000 }], customerId: null, billDisc: 0, salesBy: null, payments: [{ mode: 'cash', amount: 190_000 }] })
    const shop = billingContext().shop
    const first = receiptText(b, shop, 'regular')
    expect(first.split('\n')[0]).toMatch(/^=+$/)
    expect(first).toContain('QTY x RATE')
    expect(first).toMatch(/Items 1\s+Qty 2/)
    expect(first).toMatch(/Subtotal\s+2,?000\.00/)
    expect(first).toContain('You saved Rs 100.00!')
    const copy = receiptText(b, shop, 'regular', true)
    expect(copy).toContain('** DUPLICATE **')
    expect(copy).not.toContain('QTY x RATE')
    // both copies: subtotal, discounts, total, then the GST inside it, with no Taxable line
    for (const t of [first, copy]) {
      expect(t).not.toContain('Taxable')
      expect(t).toMatch(/Subtotal[^\n]*\n(Item discounts[^\n]*\n)?(Bill discount[^\n]*\n)?(=+\n)?TOTAL[^\n]*\n(=+\n)?CGST \(included\)/)
    }
    expect(copy).not.toContain('You saved')
  })
})

describe('the discount on the MRP, on the receipt', () => {
  const sold = (name: string, price: number, discount: { kind: 'percent' | 'flat'; value: number }) => {
    const cat = listCategories().find((c) => c.name === 'Shirts')!.id
    createProduct({ name, brand: 'Own', categoryId: cat, mrp: 80_000, salePrice: price, discount, cost: 40_000, sizes: ['M'], colours: ['Blue'], opening: { 'Blue|M': 5 } })
    openDay(0)
    const v = sellableSearch(name)[0]!
    const b = createBill({ lines: [{ variantId: v.id, qty: 1, disc: 0 }], customerId: null, billDisc: 0, salesBy: null, payments: [{ mode: 'cash', amount: price }] })
    return receiptText(b, billingContext().shop, 'regular')
  }
  it('says a percentage as a percentage', () => {
    expect(sold('Ten off', 72_000, { kind: 'percent', value: 10 })).toContain('\n  MRP 800.00  10% off\n')
  })
  it('says a flat discount as an amount', () => {
    expect(sold('Flat off', 70_000, { kind: 'flat', value: 100 })).toContain('\n  MRP 800.00  Flat Rs 100 off\n')
  })
  it('says nothing for an item sold at MRP', () => {
    make('Full price')
    openDay(0)
    const v = sellableSearch('Full price')[0]!
    const b = createBill({ lines: [{ variantId: v.id, qty: 1, disc: 0 }], customerId: null, billDisc: 0, salesBy: null, payments: [{ mode: 'cash', amount: 100_000 }] })
    expect(receiptText(b, billingContext().shop, 'regular')).not.toContain('MRP')
  })
})

describe('a sale price is never above the MRP', () => {
  it('is refused when the product is added and when the price is changed', () => {
    const cat = listCategories().find((c) => c.name === 'Shirts')!.id
    expect(() => createProduct({ name: 'Dear', brand: 'Own', categoryId: cat, mrp: 50_000, salePrice: 90_000, cost: 20_000, sizes: ['M'], colours: ['Blue'], opening: {} })).toThrow('more than the MRP')
    const id = make('Fine').variantIds[0]!
    expect(() => updatePrices(id, 100_000, 100_100)).toThrow('more than the MRP')
    expect(() => updatePrices(id, 100_000, 90_000)).not.toThrow()
  })
})

describe('a bill made while GST was added on top', () => {
  it('still adds up: the GST is listed above the total and the coins keep their value', () => {
    make('Old')
    openDay(0)
    const v = sellableSearch('Old')[0]!
    const b = createBill({ lines: [{ variantId: v.id, qty: 1, disc: 0 }], customerId: null, billDisc: 0, salesBy: null, payments: [{ mode: 'cash', amount: 100_000 }] })
    // as such a bill was saved: 1,000 + 5% on top, with coins worth 10 taken off before the tax
    getDb().prepare('UPDATE bills SET tax_included=0,coins_used=10,taxable=99000,cgst=2475,sgst=2475,grand=103950 WHERE id=?').run(b.id)
    getDb().prepare('UPDATE bill_lines SET taxable=99000,cgst=2475,sgst=2475,total=103950 WHERE bill_id=?').run(b.id)
    const old = getBill(b.id)
    expect(old).toMatchObject({ gstAdded: 4_950, coinValue: 1_000 })
    expect(old.subtotal - old.coinValue! + old.gstAdded).toBe(old.grand)
    const text = receiptText(old, billingContext().shop, 'regular')
    expect(text).toMatch(/CGST[^\n]*\nSGST[^\n]*\n=+\nTOTAL/)
    expect(text).not.toContain('(included)')
  })
})
