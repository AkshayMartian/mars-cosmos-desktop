import { beforeEach, describe, expect, it } from 'vitest'
import { getDb, openDb } from '../db'
import { receiptText } from '@shared/receipt'
import { billingContext, createBill, openDay, sellableSearch } from './billing'
import { billDetail, cancelBill, collectDue, listBills } from './bills'
import { createProduct, listCategories } from './catalogue'
import { createCustomer, findCustomerByMobile, getCustomer } from './customers'
import { daySummary } from './dayend'
import { doReturn, getBillForReturn } from './returns'
import { setCurrent } from './session'

let cust = ''
beforeEach(() => {
  openDb(':memory:', { sampleTeam: true })
  setCurrent((getDb().prepare("SELECT id FROM staff WHERE role='owner'").get() as { id: string }).id)
  const cat = listCategories().find((c) => c.name === 'Shirts')!.id
  createProduct({ name: 'Credit Shirt', brand: 'Own', categoryId: cat, mrp: 100_000, salePrice: 100_000, cost: 50_000, sizes: ['M'], colours: ['Blue'], opening: { 'Blue|M': 20 } })
  cust = createCustomer({ mobile: '9876500045', name: 'Rahul Shah', waConsent: false, offersConsent: false }).id
  openDay(10_000)
})

// two shirts: 2,000 + 5% GST = 2,100; 500 paid in cash, 1,600 left unpaid
const sell = (paid = 50_000, unpaid = 160_000, customerId: string | null = cust) =>
  createBill({ lines: [{ variantId: sellableSearch('Credit Shirt')[0]!.id, qty: 2, disc: 0 }], customerId, billDisc: 0, salesBy: null, payments: paid ? [{ mode: 'cash', amount: paid }] : [], unpaid })

describe('unpaid bills', () => {
  it('keeps what is left unpaid, and needs a customer and exact amounts', () => {
    expect(() => sell(50_000, 160_000, null)).toThrow('pay later')
    expect(() => sell(50_000, 100_000)).toThrow('add up')
    const b = sell()
    expect(b.due).toBe(160_000)
    expect(receiptText(b, billingContext().shop, 'regular')).toMatch(/UNPAID \(to pay\)\s+Rs 1,600\.00/)
    expect(listBills('all', '', 'unpaid').map((r) => [r.no, r.due])).toEqual([[b.no, 160_000]])
    expect(listBills('all', '', 'paid')).toEqual([])
    expect(getCustomer(cust).due).toBe(160_000)
    expect(findCustomerByMobile('9876500045')!.due).toBe(160_000)
    expect(daySummary().cashIn).toBe(50_000)
  })

  it('takes the money later, into the day it is received', () => {
    const b = sell(0, 210_000)
    expect(() => collectDue({ billId: b.id, mode: 'cash', amount: 220_000 })).toThrow('up to what is due')
    expect(collectDue({ billId: b.id, mode: 'upi', amount: 10_000 }).bill.due).toBe(200_000)
    expect(daySummary().cashIn).toBe(0)
    // the next day: close this one and collect the rest in cash
    getDb().prepare("UPDATE day_sessions SET status='closed'").run()
    expect(() => collectDue({ billId: b.id, mode: 'cash', amount: 200_000 })).toThrow('Start the day')
    openDay(0)
    expect(collectDue({ billId: b.id, mode: 'cash', amount: 200_000 }).bill.due).toBe(0)
    expect(daySummary().cashIn).toBe(200_000)
    expect(listBills('all', '', 'paid')).toHaveLength(1)
    expect(() => collectDue({ billId: b.id, mode: 'cash', amount: 100 })).toThrow('Nothing is due')
  })

  it('takes returned goods off the unpaid amount before giving anything back', () => {
    const b = sell() // 500 paid, 1,600 unpaid
    const line = getBillForReturn(b.id)
    expect(line.due).toBe(160_000)
    const serials = line.lines[0]!.pieces
    const one = doReturn({ billId: b.id, lines: [{ lineId: line.lines[0]!.id, qty: 1, ...(serials.length ? { serials: serials.slice(0, 1) } : {}) }], newLines: [], settle: 'cash', payMode: 'cash' })
    expect(one).toMatchObject({ dueCleared: 105_000, cashRefund: 0 })
    expect(billDetail(b.id).bill.due).toBe(55_000)
    const rest = getBillForReturn(b.id).lines[0]!
    const two = doReturn({ billId: b.id, lines: [{ lineId: rest.id, qty: 1, ...(rest.pieces.length ? { serials: rest.pieces.slice(0, 1) } : {}) }], newLines: [], settle: 'cash', payMode: 'cash' })
    expect(two).toMatchObject({ dueCleared: 55_000, cashRefund: 50_000 }) // only what was really paid comes back
    expect(billDetail(b.id).bill.due).toBe(0)
    expect(daySummary()).toMatchObject({ cashIn: 50_000, cashOut: 50_000 })
  })

  it('a cancelled unpaid bill owes nothing', () => {
    const b = sell()
    cancelBill({ billId: b.id, reason: 'Wrong bill' })
    expect(billDetail(b.id).bill.due).toBe(0)
    expect(getCustomer(cust).due).toBe(0)
  })
})
