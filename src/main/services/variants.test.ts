import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { getDb, openDb } from '../db'
import { setPhotoDir } from '../photoStore'
import { addVariants, createProduct, getProduct, listCategories, renameVariantPart, updatePrices, updateProduct } from './catalogue'
import { setCurrent } from './session'

const as = (role: string) => setCurrent((getDb().prepare('SELECT id FROM staff WHERE role=?').get(role) as { id: string }).id)
const make = () => createProduct({
  name: 'Polo Shirt', brand: '', categoryId: listCategories()[0]!.id, mrp: 100_000, salePrice: 90_000, cost: 50_000,
  sizes: ['M', 'L'], colours: ['Blue'], opening: { 'Blue|M': 4 }
}).id
const stockOf = (id: string, colour: string, size: string) => getProduct(id).variants.find((v) => v.colour === colour && v.size === size)?.stock

beforeEach(() => { openDb(':memory:', { sampleTeam: true }); setCurrent(null); setPhotoDir(mkdtempSync(join(tmpdir(), 'mars-var-'))) })

describe('add a colour or size to a product that exists', () => {
  it('adds the new colour in every size, priced like the product, with its own barcodes and opening stock', () => {
    as('owner')
    const id = make()
    const r = addVariants(id, { colours: ['Red'], sizes: [], opening: { 'Red|M': 3 } })
    expect(r.variantIds).toHaveLength(2)
    const p = getProduct(id)
    expect(p.variants).toHaveLength(4)
    expect(stockOf(id, 'Red', 'M')).toBe(3)
    expect(stockOf(id, 'Red', 'L')).toBe(0)
    expect(stockOf(id, 'Blue', 'M')).toBe(4) // what was there is untouched
    expect(p.variants.find((v) => v.colour === 'Red')).toMatchObject({ mrp: 100_000, salePrice: 90_000, cost: 50_000 })
    expect(new Set(p.variants.map((v) => v.barcode)).size).toBe(4)
  })

  it('adds a new size for every colour, and a colour and a size together', () => {
    as('owner')
    const id = make()
    addVariants(id, { colours: [], sizes: ['XL'] })
    expect(getProduct(id).variants.map((v) => `${v.colour}|${v.size}`)).toEqual(['Blue|M', 'Blue|L', 'Blue|XL'])
    addVariants(id, { colours: ['Red'], sizes: ['S'] }) // Red × M, L, XL, S and Blue × S
    expect(getProduct(id).variants).toHaveLength(8)
  })

  it('does not add what exists (other capitals count as the same) and asks for something to add', () => {
    as('owner')
    const id = make()
    expect(() => addVariants(id, { colours: ['blue'], sizes: ['m'] })).toThrow('already has every')
    expect(() => addVariants(id, { colours: [], sizes: [] })).toThrow('Enter a colour or a size')
    expect(() => addVariants('nope', { colours: ['Red'], sizes: [] })).toThrow('Product not found')
    expect(getProduct(id).variants).toHaveLength(2)
  })

  it('is for the owner and the manager only', () => {
    as('owner')
    const id = make()
    as('cashier')
    expect(() => addVariants(id, { colours: ['Red'], sizes: [] })).toThrow('not allowed')
  })
})

describe('rename a colour or size', () => {
  it('renames every item of it and keeps the photo row with the colour', () => {
    as('owner')
    const id = make()
    addVariants(id, { colours: ['Red'], sizes: [] })
    getDb().prepare("INSERT INTO product_photos (id,product_id,colour,file_path,sort_order,created_at,updated_at) VALUES ('ph',?,'Red','x.jpg',1,'t','t')").run(id)
    renameVariantPart(id, 'colour', 'Red', 'Red #C62828')
    expect(getProduct(id).variants.filter((v) => v.colour === 'Red #C62828')).toHaveLength(2)
    expect((getDb().prepare('SELECT colour FROM product_photos WHERE id=?').get('ph') as { colour: string }).colour).toBe('Red #C62828')
    renameVariantPart(id, 'size', 'L', 'XL')
    expect(getProduct(id).variants.map((v) => v.size)).toEqual(['M', 'XL', 'M', 'XL'])
  })

  it('refuses a name the product already has, an empty name, and a colour that is not there', () => {
    as('owner')
    const id = make()
    expect(() => renameVariantPart(id, 'size', 'M', 'l')).toThrow('already has the size "L"')
    expect(() => renameVariantPart(id, 'colour', 'Blue', '  ')).toThrow('Enter the colour')
    expect(() => renameVariantPart(id, 'colour', 'Pink', 'Rose')).toThrow('no colour "Pink"')
    renameVariantPart(id, 'colour', 'Blue', 'blue') // only the capitals change
    expect(getProduct(id).variants[0]!.colour).toBe('blue')
  })
})

describe('edit GST, discount and cost of a product that exists', () => {
  it('stores a GST rate, clears it, and refuses a bad one', () => {
    as('owner')
    const id = make()
    const head = { name: 'Polo Shirt', brand: '', categoryId: getProduct(id).categoryId }
    updateProduct(id, { ...head, gstRate: 12 })
    expect(getProduct(id).gstRate).toBe(12)
    updateProduct(id, head) // not sent = kept
    expect(getProduct(id).gstRate).toBe(12)
    updateProduct(id, { ...head, gstRate: null })
    expect(getProduct(id).gstRate).toBeNull()
    expect(() => updateProduct(id, { ...head, gstRate: 40 })).toThrow('0 to 28')
  })

  it('keeps a discount only while it gives the sale price of every item', () => {
    as('owner')
    const id = make() // MRP 1000, sale 900
    const head = { name: 'Polo Shirt', brand: '', categoryId: getProduct(id).categoryId }
    updateProduct(id, { ...head, discount: { kind: 'percent', value: 10 } })
    expect(getProduct(id).discount).toEqual({ kind: 'percent', value: 10 })
    updateProduct(id, { ...head, discount: { kind: 'percent', value: 25 } }) // would not give 900
    expect(getProduct(id).discount).toBeNull()
  })

  it('changes the cost with the prices, for the owner and manager only', () => {
    as('owner')
    const id = make()
    const v = getProduct(id).variants[0]!
    updatePrices(v.id, v.mrp, v.salePrice, 60_000)
    expect(getProduct(id).variants[0]!.cost).toBe(60_000)
    updatePrices(v.id, v.mrp, v.salePrice) // cost not sent = kept
    expect(getProduct(id).variants[0]!.cost).toBe(60_000)
    expect(() => updatePrices(v.id, v.mrp, v.salePrice, -1)).toThrow('negative')
    as('cashier')
    getDb().prepare('UPDATE staff SET can_change_price=1 WHERE role=?').run('cashier')
    expect(() => updatePrices(v.id, v.mrp, v.salePrice, 1)).toThrow('change the cost')
  })
})
