import { beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setPhotoDir } from '../photoStore'
import { localPhotoFiles } from './cloudBackup'
import { getDb, openDb } from '../db'
import { login } from './auth'
import { archiveProduct, colourShades, saveColourShade, createCategory, createProduct, deleteCategory, deleteProduct, getProduct, listCategories, listProducts, restoreProduct, setBrandBarcode, setCategoryIcon, updatePrices, updateProduct } from './catalogue'
import { setCurrent } from './session'
import { sellableByIds } from './billing'
import { addBillFile, billFilePath, billImage, createSupplier, listSuppliers, supplierBills, updateSupplier, saveBillBytes, productPurchases, recentPurchases, savePurchaseDraft, searchVariants, stockHistory, stockIn, stockLevels } from './stock'

const staffId = (role: string) => (getDb().prepare('SELECT id FROM staff WHERE role=?').get(role) as { id: string }).id
const as = (role: string) => setCurrent(staffId(role))

const shirt = () => ({
  name: 'Slim Shirt', brand: 'Own', categoryId: listCategories().find((c) => c.name === 'Shirts')!.id,
  mrp: 149_900, salePrice: 149_900, cost: 78_000, sizes: ['S', 'M'], colours: ['Blue', 'White'],
  opening: { 'Blue|S': 5, 'White|M': 3 }
})

beforeEach(() => { openDb(':memory:', { sampleTeam: true }); setCurrent(null) })

describe('login', () => {
  it('a person signs in at once, with no PIN change asked, and keeps their role', () => {
    getDb().prepare("UPDATE staff SET must_change_pin=1 WHERE role='cashier'").run() // set by an earlier version: ignored now
    expect(login(staffId('cashier'), '3333').ok).toBe(true)
    expect(() => createProduct(shirt())).toThrow('not allowed') // cashier cannot create products
  })
  it('locks after 5 wrong PINs', () => {
    const id = staffId('manager')
    for (let i = 0; i < 4; i++) expect(login(id, '9999').ok).toBe(false)
    expect(login(id, '9999').lockedFor).toBe(60)
    expect(login(id, '2222').ok).toBe(false)
  })
})

describe('catalogue', () => {
  it('creates one variant per size × colour with unique barcodes and opening stock', () => {
    as('owner')
    const { id } = createProduct(shirt())
    const p = getProduct(id)
    expect(p.variants).toHaveLength(4)
    expect(new Set(p.variants.map((v) => v.barcode)).size).toBe(4)
    expect(p.variants.every((v) => v.barcode.length === 13)).toBe(true)
    expect(p.variants.reduce((a, v) => a + v.stock, 0)).toBe(8)
    expect(listProducts()[0]).toMatchObject({ name: 'Slim Shirt', stock: 8, sizes: ['S', 'M'] })
  })
  it('rejects duplicate names and missing data', () => {
    as('manager')
    createProduct(shirt())
    expect(() => createProduct(shirt())).toThrow('already exists')
    expect(() => createProduct({ ...shirt(), name: 'X', sizes: [] })).toThrow('size')
    expect(() => createProduct({ ...shirt(), name: 'Y', mrp: 0 })).toThrow('MRP')
  })
  it('archives a product out of the list and restores it with everything intact', () => {
    as('owner')
    const { id } = createProduct(shirt())
    archiveProduct(id)
    expect(listProducts()).toHaveLength(0)
    expect(listProducts('', '', true).map((p) => p.name)).toEqual(['Slim Shirt']) // visible under "Show archived"
    expect(getProduct(id)).toMatchObject({ active: false })
    expect(getProduct(id).variants).toHaveLength(4)
    restoreProduct(id)
    expect(listProducts()[0]).toMatchObject({ name: 'Slim Shirt', stock: 8 })
    expect(listProducts('', '', true)).toHaveLength(0)
  })
  it('will not restore over a newer product with the same name, and only for owner/manager', () => {
    as('owner')
    const old = createProduct(shirt()).id
    archiveProduct(old)
    createProduct(shirt()) // same name is free again while the first is archived
    expect(() => restoreProduct(old)).toThrow('Another product with this name')
    as('cashier')
    expect(() => archiveProduct(old)).toThrow('not allowed')
    expect(() => restoreProduct(old)).toThrow('not allowed')
  })
  it('only price-permitted staff can change prices', () => {
    as('owner')
    const v = getProduct(createProduct(shirt()).id).variants[0]!
    as('cashier')
    expect(() => updatePrices(v.id, 100_000, 100_000)).toThrow('not allowed')
    as('manager')
    updatePrices(v.id, 100_000, 90_000)
    expect(getProduct(v.productId).variants[0]!.salePrice).toBe(90_000)
  })
  it('keeps brand barcodes unique and findable by scan', () => {
    as('owner')
    const vs = getProduct(createProduct(shirt()).id).variants
    setBrandBarcode(vs[0]!.id, '8901234567890')
    expect(() => setBrandBarcode(vs[1]!.id, '8901234567890')).toThrow('already used')
    expect(searchVariants('8901234567890').map((r) => r.id)).toEqual([vs[0]!.id])
  })
})

describe('stock in', () => {
  it('adds stock, updates cost and records history', () => {
    as('store')
    // store staff cannot create products, so make one as owner first
    as('owner')
    const v = getProduct(createProduct(shirt()).id).variants[0]!
    as('store')
    const sup = createSupplier({ name: 'Shree Textiles' })
    const r = stockIn({ supplierId: sup.id, billNo: 'ST/1', billDate: '2026-11-01', lines: [{ variantId: v.id, qty: 6, cost: 80_000 }] })
    expect(r.qty).toBe(6)
    expect(stockLevels('Slim')[0]!.qty).toBe(11) // 5 opening + 6
    expect(stockHistory(v.id)[0]).toMatchObject({ type: 'purchase', qty: 6, ref: 'ST/1' })
    expect(getProduct(v.productId).variants[0]!.cost).toBe(80_000)
  })
  it('lists recent purchases with supplier, bill number, pieces and value, newest first', () => {
    as('owner')
    const v = getProduct(createProduct(shirt()).id).variants[0]!
    as('store')
    const sup = createSupplier({ name: 'Om Accessories', mobile: '9909033344', gstin: '24ccccc3333c1z2' })
    expect(sup.gstin).toBe('24CCCCC3333C1Z2') // stored upper-case
    stockIn({ supplierId: sup.id, billNo: 'OM/1', billDate: '2026-11-01', lines: [{ variantId: v.id, qty: 4, cost: 50_000 }] })
    stockIn({ supplierId: null, billNo: '', billDate: '', lines: [{ variantId: v.id, qty: 2, cost: 60_000 }] })
    const r = recentPurchases()
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ supplier: null, billNo: null, qty: 2, total: 120_000 })
    expect(r[1]).toMatchObject({ supplier: 'Om Accessories', billNo: 'OM/1', qty: 4, total: 200_000 })
  })
  it('a purchase bill keeps the expense charge, what was paid and what is still due; a draft adds no stock', () => {
    as('owner')
    const v = getProduct(createProduct(shirt()).id).variants[0]!
    as('store')
    const before = stockLevels('Slim')[0]!.qty
    stockIn({ supplierId: null, billNo: 'A/1', billDate: '', lines: [{ variantId: v.id, qty: 2, cost: 50_000 }], expense: 5_000, paid: 40_000, notes: 'freight' })
    stockIn({ supplierId: null, billNo: 'A/2', billDate: '', lines: [{ variantId: v.id, qty: 1, cost: 10_000 }], paid: 999_999 }) // paid more than the total: capped
    savePurchaseDraft({ supplierId: null, billNo: 'D/1', pcs: 12, items: 2, subtotal: 300_000, expense: 0 })
    const r = recentPurchases()
    expect(r.map((x) => x.billNo)).toEqual(['D/1', 'A/2', 'A/1'])
    expect(r[0]).toMatchObject({ status: 'draft', qty: 12, total: 300_000, due: 300_000 })
    expect(r[1]).toMatchObject({ status: 'paid', total: 10_000, due: 0 })
    expect(r[2]).toMatchObject({ status: 'open', total: 105_000, due: 65_000 }) // 2 × 500 + 50 expense, 400 paid
    expect(stockLevels('Slim')[0]!.qty).toBe(before + 3) // the draft added nothing
  })
  it('a product shows where it was bought: supplier, bill, pieces, newest first; cost only for the owner and manager', () => {
    as('owner')
    const v = getProduct(createProduct(shirt()).id).variants[0]!
    as('store')
    const sup = createSupplier({ name: 'Om Accessories' })
    stockIn({ supplierId: sup.id, billNo: 'OM/1', billDate: '', lines: [{ variantId: v.id, qty: 4, cost: 50_000 }] })
    stockIn({ supplierId: null, billNo: '', billDate: '', lines: [{ variantId: v.id, qty: 2, cost: 60_000 }] })
    as('owner')
    const r = productPurchases(v.productId)
    expect(r).toHaveLength(2)
    expect(r[0]).toMatchObject({ supplier: null, qty: 2, cost: 60_000 })
    expect(r[1]).toMatchObject({ supplier: 'Om Accessories', billNo: 'OM/1', qty: 4, cost: 50_000 })
    as('cashier')
    expect(productPurchases(v.productId)[1]).toMatchObject({ supplier: 'Om Accessories', cost: null })
  })
  it('a supplier shows only their own bills with items, newest bill date first; money only for the owner and manager', () => {
    as('owner')
    const v = getProduct(createProduct(shirt()).id).variants[0]!
    const sup = createSupplier({ name: 'Om Accessories' })
    const other = createSupplier({ name: 'Shree Textiles' })
    stockIn({ supplierId: sup.id, billNo: 'OM/2', billDate: '2026-11-20', lines: [{ variantId: v.id, qty: 2, cost: 60_000 }] })
    stockIn({ supplierId: sup.id, billNo: 'OM/1', billDate: '2026-11-01', lines: [{ variantId: v.id, qty: 4, cost: 50_000 }] })
    stockIn({ supplierId: other.id, billNo: 'ST/1', billDate: '2026-11-25', lines: [{ variantId: v.id, qty: 1, cost: 10_000 }] })
    const r = supplierBills(sup.id)
    expect(r.map((b) => b.billNo)).toEqual(['OM/2', 'OM/1'])
    expect(r[1]).toMatchObject({ qty: 4, total: 200_000, file: null, lines: [{ qty: 4, cost: 50_000 }] })
    as('store')
    expect(supplierBills(sup.id)[1]).toMatchObject({ qty: 4, total: null, lines: [{ cost: null }] })
    as('cashier')
    expect(() => supplierBills(sup.id)).toThrow()
  })
  it('a bill file can be added to an old stock-in, shown as a picture, and replaced by a PDF', () => {
    setPhotoDir(mkdtempSync(join(tmpdir(), 'bill-')))
    as('owner')
    const v = getProduct(createProduct(shirt()).id).variants[0]!
    const sup = createSupplier({ name: 'BB' })
    const { purchaseId } = stockIn({ supplierId: sup.id, billNo: 'S1', billDate: '', lines: [{ variantId: v.id, qty: 1, cost: 100 }] })
    expect(billImage(purchaseId)).toBeNull()
    addBillFile(purchaseId, saveBillBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])).file)
    expect(supplierBills(sup.id)[0]).toMatchObject({ file: 'jpg' })
    expect(billImage(purchaseId)).toMatch(/^data:image\/jpeg;base64,/)
    const photo = billFilePath(purchaseId)
    addBillFile(purchaseId, saveBillBytes(new TextEncoder().encode('%PDF-1.4 x')).file)
    expect(supplierBills(sup.id)[0]).toMatchObject({ file: 'pdf' })
    expect(billImage(purchaseId)).toBeNull()
    expect(existsSync(photo)).toBe(false)
    expect(() => addBillFile('nope', 'tmp-x.jpg')).toThrow('That purchase was not found.')
    as('cashier')
    expect(() => billImage(purchaseId)).toThrow()
  })
  it('a saved supplier can be changed, with the same checks as a new one', () => {
    as('store')
    const sup = createSupplier({ name: 'Om Accessories' })
    updateSupplier(sup.id, { name: 'Om Traders', mobile: '9909033344', gstin: '24ccccc3333c1z2', address: '12 Ring Road, Surat' })
    expect(listSuppliers()).toEqual([{ id: sup.id, name: 'Om Traders', mobile: '9909033344', gstin: '24CCCCC3333C1Z2', address: '12 Ring Road, Surat' }])
    expect(() => updateSupplier(sup.id, { name: ' ' })).toThrow('Enter the supplier name.')
    expect(() => updateSupplier('nope', { name: 'X' })).toThrow('Supplier not found.')
    as('cashier')
    expect(() => updateSupplier(sup.id, { name: 'X' })).toThrow()
  })
  it('a product can have an internal name: optional, searchable, kept unless changed', () => {
    as('owner')
    const plain = createProduct(shirt())
    expect(getProduct(plain.id).internalName).toBe('')
    updateProduct(plain.id, { name: 'Slim Shirt', internalName: ' RACK-7A ', brand: '', categoryId: getProduct(plain.id).categoryId })
    expect(getProduct(plain.id).internalName).toBe('RACK-7A')
    expect(listProducts('rack-7a')).toMatchObject([{ id: plain.id, internalName: 'RACK-7A' }])
    expect(searchVariants('rack-7a').length).toBeGreaterThan(0)
    updateProduct(plain.id, { name: 'Slim Shirt', brand: '', categoryId: getProduct(plain.id).categoryId })
    expect(getProduct(plain.id).internalName).toBe('RACK-7A')
    expect(() => updateProduct(plain.id, { name: 'Slim Shirt', internalName: 'x'.repeat(61), brand: '', categoryId: getProduct(plain.id).categoryId })).toThrow('at most 60')
  })
  it('the products search finds by name, internal name, category and colour, and lists the whole product', () => {
    as('owner')
    const made = createProduct({ ...shirt(), internalName: 'RACK-7A' })
    const d = getProduct(made.id)
    const category = listCategories().find((c) => c.id === d.categoryId)!.name
    const colour = d.variants[0]!.colour
    const all = listProducts()[0]!
    for (const q of ['slim', 'rack-7a', category, colour, colour + ' slim', d.variants[0]!.barcode])
      expect(listProducts(q), q).toMatchObject([{ id: made.id, colours: all.colours, sizes: all.sizes, stock: all.stock }])
    expect(listProducts('purple')).toEqual([])
  })
  it('stock in finds an item by category, colour and internal name, and by scanning its sticker', () => {
    as('owner')
    const d = getProduct(createProduct({ ...shirt(), internalName: 'RACK-7A', trackSerials: true }).id)
    const v = d.variants[0]!
    const category = listCategories().find((c) => c.id === d.categoryId)!.name
    for (const q of [category, v.colour, 'rack-7a', 'slim ' + category]) expect(searchVariants(q).map((r) => r.id), q).toContain(v.id)
    for (const q of [v.barcode, v.barcode + '-1', v.barcode + '1']) expect(searchVariants(q).map((r) => r.id), q).toEqual([v.id])
    expect(stockLevels(category).length).toBeGreaterThan(0)
  })
  it('keeps one shade for each colour name the shop picks from the palette', () => {
    as('owner')
    expect(colourShades()).toEqual({})
    saveColourShade('Peacock blue', '#11737a')
    expect(saveColourShade(' peacock  BLUE ', '#0a6c70')).toEqual({ 'peacock BLUE': '#0A6C70' })
    expect(() => saveColourShade(' ', '#000000')).toThrow('name')
    expect(() => saveColourShade('Teal', 'teal')).toThrow('shade')
    as('cashier')
    expect(Object.keys(colourShades())).toHaveLength(1) // every screen needs them
    expect(() => saveColourShade('Teal', '#11737A')).toThrow('not allowed')
  })
  it('the discount typed on a new product reaches billing', () => {
    as('owner')
    const d = getProduct(createProduct({ ...shirt(), mrp: 80_000, salePrice: 72_000, discount: { kind: 'percent', value: 10 } }).id)
    expect(sellableByIds([d.variants[0]!.id])[0]!.offer).toEqual({ kind: 'percent', percent: 10, amount: 8_000 })
  })
  it('opening stock with a supplier is saved as a purchase from them and shows under Bought from', () => {
    as('store')
    const sup = createSupplier({ name: 'Om Accessories' })
    as('owner')
    const made = createProduct({ ...shirt(), supplierId: sup.id, supplierBillNo: 'OM/9', opening: { 'Blue|M': 3 } })
    const r = productPurchases(made.id)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ supplier: 'Om Accessories', billNo: 'OM/9', qty: 3 })
    const none = createProduct({ ...shirt(), name: 'Plain tee', opening: { 'Blue|M': 2 } })
    expect(productPurchases(none.id)).toHaveLength(0) // no supplier chosen: as before
    expect(() => createProduct({ ...shirt(), name: 'Bad sup', supplierId: 'nope' })).toThrow('Supplier not found.')
  })
  it('categories have a "type of item" picture: chosen, guessed from the name, changeable; products and bill items carry it', () => {
    as('owner')
    const names = Object.fromEntries(listCategories().map((c) => [c.name, c.icon]))
    expect(names['Shirts']).toBe('shirt'); expect(names['T-Shirts']).toBe('tee'); expect(names['Jeans']).toBe('jeans'); expect(names['Watches']).toBe('watch')
    expect(createCategory({ name: 'Kurta Sets', hsn: '6211', gst: 'auto' }).icon).toBe('kurta') // guessed
    expect(createCategory({ name: 'Mystery', hsn: '', gst: 'auto', icon: 'jacket' }).icon).toBe('jacket') // chosen
    expect(createCategory({ name: 'Gift cards', hsn: '', gst: 'auto' }).icon).toBe('other')
    const shirts = listCategories().find((c) => c.name === 'Shirts')!
    const made = createProduct(shirt())
    expect(listProducts('Slim')[0]!.categoryIcon).toBe('shirt')
    expect(sellableByIds([getProduct(made.id).variants[0]!.id])[0]!.icon).toBe('shirt')
    setCategoryIcon(shirts.id, 'tee')
    // delete: refused while products are in it, allowed when empty, never the service category
    expect(() => deleteCategory(shirts.id)).toThrow('1 product is in Shirts')
    const empty = createCategory({ name: 'Empty one', hsn: '', gst: 'auto' })
    deleteCategory(empty.id)
    expect(listCategories().some((c) => c.id === empty.id)).toBe(false)
    const svc = (getDb().prepare('SELECT id FROM categories WHERE is_service=1').get() as { id: string }).id
    expect(() => deleteCategory(svc)).toThrow('cannot be deleted')
    expect(() => deleteCategory('nope')).toThrow('Category not found.')
    expect(listProducts('Slim')[0]!.categoryIcon).toBe('tee')
    expect(() => setCategoryIcon(shirts.id, 'nope')).toThrow('Choose one of the pictures.')
    as('cashier')
    expect(() => setCategoryIcon(shirts.id, 'jeans')).toThrow('not allowed')
  })
  it('delete product: only a mistake (nothing but opening stock) goes; anything with history must be archived', () => {
    as('owner')
    const sup = (as('store'), createSupplier({ name: 'Om' })); as('owner')
    const mistake = createProduct({ ...shirt(), name: 'Mistake tee', supplierId: sup.id, supplierBillNo: 'OM/1' })
    expect(listProducts('Mistake')).toHaveLength(1)
    deleteProduct(mistake.id)
    expect(listProducts('Mistake')).toHaveLength(0)
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM purchases').get()).toEqual({ n: 0 }) // the opening-stock purchase went with it
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM pieces').get()).toEqual({ n: 0 })
    // a real stock-in is history: archive instead
    const kept = createProduct({ ...shirt(), name: 'Real tee' })
    const v = getProduct(kept.id).variants[0]!
    as('store'); stockIn({ supplierId: null, billNo: '', billDate: '', lines: [{ variantId: v.id, qty: 2, cost: 50_000 }] }); as('owner')
    expect(() => deleteProduct(kept.id)).toThrow('Archive it instead')
    expect(listProducts('Real')).toHaveLength(1)
    expect(() => deleteProduct('nope')).toThrow('Product not found.')
    as('cashier')
    expect(() => deleteProduct(kept.id)).toThrow('not allowed')
  })
  it('product list: cost (lowest to highest) is for the owner and manager, hidden from the cashier', () => {
    as('owner')
    const id = createProduct(shirt()).id
    const name = getProduct(id).name
    getDb().prepare("UPDATE variants SET cost=cost+10000 WHERE id=(SELECT id FROM variants WHERE product_id=? LIMIT 1)").run(id)
    const row = listProducts(name)[0]!
    expect(row.cost).not.toBeNull()
    expect(row.costMax! - row.cost!).toBe(10_000)
    as('cashier')
    expect(listProducts(name)[0]).toMatchObject({ cost: null, costMax: null })
  })
  it('refuses a bad supplier GSTIN or an empty name', () => {
    as('store')
    expect(() => createSupplier({ name: 'X', gstin: '123' })).toThrow('15 letters')
    expect(() => createSupplier({ name: '  ' })).toThrow('supplier name')
  })
  it('mobile is optional, but when given it must be 10 digits (stored as digits only)', () => {
    as('store')
    for (const m of ['12345', '99090333445', 'abcdefghij', '5909033344']) expect(() => createSupplier({ name: 'M', mobile: m })).toThrow('Indian mobile')
    expect(createSupplier({ name: 'No mobile', mobile: '  ' }).mobile).toBeNull()
    expect(createSupplier({ name: 'Spaced', mobile: '99090 33344' }).mobile).toBe('9909033344')
  })
  it('rejects bad quantities and cashiers, and is all-or-nothing', () => {
    as('owner')
    const vs = getProduct(createProduct(shirt()).id).variants
    expect(() => stockIn({ supplierId: null, billNo: '', billDate: '', lines: [{ variantId: vs[0]!.id, qty: 0, cost: 0 }] })).toThrow('whole numbers')
    expect(() => stockIn({ supplierId: null, billNo: '', billDate: '', lines: [{ variantId: vs[0]!.id, qty: 2, cost: 1 }, { variantId: 'nope', qty: 1, cost: 1 }] })).toThrow('no longer exists')
    expect(stockLevels('Slim').reduce((a, r) => a + r.qty, 0)).toBe(8)
    as('cashier')
    expect(() => stockIn({ supplierId: null, billNo: '', billDate: '', lines: [{ variantId: vs[0]!.id, qty: 1, cost: 1 }] })).toThrow('not allowed')
  })
  it('flags low stock', () => {
    as('owner')
    createProduct(shirt())
    // opening stock is Blue|S 5, White|M 3, the other two 0; minimum is 2
    expect(stockLevels('', true).map((r) => r.qty)).toEqual([0, 0])
  })
})

describe('supplier address and bill file', () => {
  const pdf = new TextEncoder().encode('%PDF-1.4 test bill')
  beforeEach(() => { openDb(':memory:', { sampleTeam: true }); setPhotoDir(mkdtempSync(join(tmpdir(), 'bills-'))); setCurrent(null); as('owner') })

  it('keeps the address', () => {
    createSupplier({ name: 'Om', address: '  12 Ring Road, Surat  ' })
    expect(listSuppliers()[0]).toMatchObject({ name: 'Om', address: '12 Ring Road, Surat' })
    expect(() => createSupplier({ name: 'X', address: 'a'.repeat(251) })).toThrow('250 characters')
  })

  it('keeps the uploaded bill on the opening-stock purchase and removes it with the product', () => {
    const sup = createSupplier({ name: 'Om' })
    const cat = listCategories()[0]!
    const input = { name: 'Shirt A', brand: '', categoryId: cat.id, mrp: 100_000, salePrice: 100_000, cost: 50_000, sizes: ['M'], colours: ['Blue'], supplierId: sup.id }
    expect(() => createProduct({ ...input, opening: {}, supplierBillFile: saveBillBytes(pdf).file })).toThrow('opening stock')
    const made = createProduct({ ...input, opening: { 'Blue|M': 3 }, supplierBillFile: saveBillBytes(pdf).file })
    const bought = productPurchases(made.id)[0]!
    expect(bought.hasBill).toBe(true)
    expect(recentPurchases()[0]!.hasBill).toBe(true)
    const path = billFilePath(bought.purchaseId)
    expect(path.endsWith(`bill-${bought.purchaseId}.pdf`)).toBe(true)
    expect(localPhotoFiles().map((f) => f.file)).toContain(`bill-${bought.purchaseId}.pdf`) // goes to the cloud backup
    deleteProduct(made.id)
    expect(existsSync(path)).toBe(false)
  })

  it('refuses a file that is not a photo or PDF, and cashiers', () => {
    expect(() => saveBillBytes(new TextEncoder().encode('hello'))).toThrow('photo or a PDF')
    as('cashier')
    expect(() => saveBillBytes(pdf)).toThrow('not allowed')
  })
})
