import { lowStockAt } from './settings'
import { discountedPrice } from '@shared/money'
import { garmentFor, garmentOf, isGarment } from '@shared/garments'
import { likeAll } from './search'
import { randomUUID } from 'node:crypto'
import { getDb } from '../db'
import { storeBarcode } from '@shared/barcode'
import type { CategoryDto, NewCategoryInput, NewProductInput, ProductDetail, ProductListRow, ProductPhotoDto, VariantDto } from '@shared/catalogue'
import { assertTemp, promoteAs, readDataUrl, removeFile, saveTemp, slug } from '../photoStore'
import { audit } from './auth'
import { requireRole, current } from './session'
import { addMove, attachBillFile } from './stock'
import { receiveBunches, syncPieces } from './serials'

/** The shades the shop picked for its colour names (Add product → Palette): name → #rrggbb. */
export function colourShades(): Record<string, string> {
  current()
  const r = getDb().prepare("SELECT value FROM settings WHERE key='colour_shades'").get() as { value: string } | undefined
  return r ? (JSON.parse(r.value) as Record<string, string>) : {}
}

export function saveColourShade(name: string, hex: string): Record<string, string> {
  requireRole('owner', 'manager')
  const n = String(name ?? '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30)
  if (!n) throw new Error('Give the colour a name.')
  if (!/^#[0-9a-f]{6}$/i.test(String(hex))) throw new Error('Choose a shade.')
  // one shade per name, however it is typed ("navy" and "Navy" are the same colour)
  const next = Object.fromEntries(Object.entries(colourShades()).filter(([k]) => k.toLowerCase() !== n.toLowerCase()))
  next[n] = hex.toUpperCase()
  getDb().prepare("INSERT INTO settings (key,value) VALUES ('colour_shades',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(next))
  return next
}

export function listCategories(): CategoryDto[] {
  return (getDb()
    .prepare(
      `SELECT id,name,hsn,gst_mode AS mode,gst_rate AS rate,icon FROM categories WHERE is_service=0 ORDER BY name`
    )
    .all() as CategoryDto[])
    .map((c) => ({ ...c, icon: garmentOf(c.icon, c.name) }))
}

function cleanInternal(text: string | undefined): string {
  const t = (text ?? '').trim()
  if (t.length > 60) throw new Error('The internal name can be at most 60 characters.')
  return t
}

/** `archived` = show only archived products (hidden from the normal list, billing and stock). */
export function listProducts(q = '', categoryId = '', archived = false): ProductListRow[] {
  const m = likeAll(q, ['x.name', 'x.internal_name', 'x.brand', 'xc.name', 'xv.colour'])
  const exact = q.trim()
  const rows = getDb()
    .prepare(
      `SELECT p.id,p.name,p.internal_name AS internalName,p.brand,p.category_id AS categoryId,c.name AS categoryName,c.icon AS categoryIcon,
              v.id AS vid,v.size,v.colour,v.mrp,v.cost,${lowStockAt()} AS minStock,COALESCE(s.qty,0) AS stock
       FROM products p
       JOIN categories c ON c.id=p.category_id
       JOIN variants v ON v.product_id=p.id AND v.active=1
       LEFT JOIN v_stock s ON s.variant_id=v.id
       WHERE p.active=? AND c.is_service=0
         AND (?='' OR p.category_id=?)
         AND (p.id IN (SELECT x.id FROM products x JOIN categories xc ON xc.id=x.category_id JOIN variants xv ON xv.product_id=x.id AND xv.active=1 WHERE ${m.sql})
           OR p.id IN (SELECT product_id FROM variants WHERE active=1 AND (barcode=? OR brand_barcode=?)))
       ORDER BY p.name, v.rowid`
    )
    .all(archived ? 0 : 1, categoryId, categoryId, ...m.args, exact, exact) as {
    id: string; name: string; internalName: string; brand: string; categoryId: string; categoryName: string; categoryIcon: string
    vid: string; size: string; colour: string; mrp: number; cost: number; minStock: number; stock: number
  }[]
  const role = (() => { try { return current().role } catch { return null } })()
  const seeCost = role === 'owner' || role === 'manager' // what the shop paid is not for the counter

  const out = new Map<string, ProductListRow>()
  for (const r of rows) {
    let p = out.get(r.id)
    if (!p) {
      p = { id: r.id, name: r.name, internalName: r.internalName, brand: r.brand, categoryId: r.categoryId, categoryName: r.categoryName, categoryIcon: garmentOf(r.categoryIcon, r.categoryName), sizes: [], colours: [], stock: 0, mrp: r.mrp, cost: seeCost ? r.cost : null, costMax: seeCost ? r.cost : null, variants: [] }
      out.set(r.id, p)
    }
    if (!p.sizes.includes(r.size)) p.sizes.push(r.size)
    if (!p.colours.includes(r.colour)) p.colours.push(r.colour)
    p.variants.push({ id: r.vid, size: r.size, colour: r.colour, stock: r.stock, minStock: r.minStock, cost: seeCost ? r.cost : null })
    p.stock += r.stock
    if (seeCost) { p.cost = Math.min(p.cost!, r.cost); p.costMax = Math.max(p.costMax!, r.cost) }
  }
  return [...out.values()]
}

export function getProduct(id: string): ProductDetail {
  const db = getDb()
  const row = db.prepare('SELECT id,name,internal_name AS internalName,brand,category_id AS categoryId,active,track_serials AS trackSerials,gst_rate AS gstRate,disc_kind AS discKind,disc_value AS discValue FROM products WHERE id=?').get(id) as
    | (Omit<ProductDetail, 'variants' | 'active' | 'trackSerials' | 'discount'> & { active: number; trackSerials: number; discKind: string; discValue: number })
    | undefined
  if (!row) throw new Error('Product not found.')
  const { discKind, discValue, ...rest } = row
  const p = { ...rest, active: !!row.active, trackSerials: !!row.trackSerials, discount: discKind === 'percent' ? { kind: 'percent' as const, value: discValue } : discKind === 'flat' ? { kind: 'flat' as const, value: discValue } : null }
  const variants = db
    .prepare(
      `SELECT v.id,v.product_id AS productId,v.size,v.colour,v.barcode,v.brand_barcode AS brandBarcode,
              v.mrp,v.sale_price AS salePrice,v.cost,${lowStockAt()} AS minStock,COALESCE(s.qty,0) AS stock
       FROM variants v LEFT JOIN v_stock s ON s.variant_id=v.id WHERE v.product_id=? AND v.active=1 ORDER BY v.rowid`
    )
    .all(id) as VariantDto[]
  return { ...p, variants }
}

function nextBarcode(): string {
  const db = getDb()
  const r = db.prepare("SELECT value FROM settings WHERE key='barcode_seq'").get() as { value: string } | undefined
  const n = (r ? (JSON.parse(r.value) as number) : 0) + 1
  db.prepare("INSERT INTO settings (key,value) VALUES ('barcode_seq',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(n))
  return storeBarcode(n)
}

const clean = (xs: string[]): string[] => [...new Set(xs.map((x) => x.trim()).filter(Boolean))]

export interface VariantSpec { size: string; colour: string; mrp: number; salePrice: number; cost: number; qty: number }

export const productNameTaken = (name: string): boolean =>
  !!getDb().prepare('SELECT 1 FROM products WHERE lower(name)=lower(?) AND active=1').get(name.trim())

/** One product + its variants + opening stock, all or nothing. Shared by the Add product form and Excel import. */
export function insertProduct(
  actorId: string,
  p: { name: string; internalName?: string; brand: string; categoryId: string; trackSerials?: boolean; gstRate?: number | null; bunchSize?: number | null; discount?: { kind: 'percent' | 'flat'; value: number } | null },
  variants: VariantSpec[],
  source: 'product' | 'import' = 'product',
  bought?: { supplierId: string; billNo: string; billFile?: string | null }
): { id: string; variantIds: string[] } {
  const db = getDb()
  const at = new Date().toISOString()
  const pid = randomUUID()
  const variantIds: string[] = []
  const purchaseId = bought && variants.some((v) => v.qty > 0) ? randomUUID() : null
  db.transaction(() => {
    if (purchaseId && bought) {
      const total = variants.reduce((a, v) => a + v.qty * v.cost, 0)
      db.prepare('INSERT INTO purchases (id,supplier_id,bill_no,bill_date,total,staff_id,at) VALUES (?,?,?,?,?,?,?)').run(purchaseId, bought.supplierId, bought.billNo || null, null, total, actorId, at)
    }
    db.prepare('INSERT INTO products (id,name,internal_name,brand,category_id,active,created_at,track_serials,gst_rate,disc_kind,disc_value) VALUES (?,?,?,?,?,1,?,?,?,?,?)').run(pid, p.name.trim(), cleanInternal(p.internalName), p.brand.trim(), p.categoryId, at, p.trackSerials ? 1 : 0, p.gstRate ?? null, p.discount?.kind ?? '', p.discount?.value ?? 0)
    const ins = db.prepare('INSERT INTO variants (id,product_id,size,colour,barcode,mrp,sale_price,cost) VALUES (?,?,?,?,?,?,?,?)')
    for (const v of variants) {
      const vid = randomUUID()
      ins.run(vid, pid, v.size, v.colour, nextBarcode(), v.mrp, v.salePrice || v.mrp, v.cost)
      variantIds.push(vid)
      if (v.qty > 0) {
        addMove({ variantId: vid, qty: v.qty, type: 'opening', ref: source, reason: source === 'import' ? 'Excel import' : 'Opening stock', staffId: actorId, at })
        if (purchaseId) db.prepare('INSERT INTO purchase_lines (purchase_id,variant_id,qty,cost) VALUES (?,?,?,?)').run(purchaseId, vid, v.qty, v.cost)
        receiveBunches(vid, v.qty, p.bunchSize, { staffId: actorId, ref: 'opening stock', ...(purchaseId ? { purchaseId } : {}), at })
      }
    }
    audit(actorId, source === 'import' ? 'product_import' : 'product_create', { id: pid, variants: variantIds.length })
  })()
  if (purchaseId && bought?.billFile) attachBillFile(purchaseId, bought.billFile)
  return { id: pid, variantIds }
}

const SALE_OVER_MRP = 'The sale price cannot be more than the MRP.'

export function createProduct(input: NewProductInput): { id: string; variantIds: string[] } {
  const actor = requireRole('owner', 'manager')
  const db = getDb()
  const name = input.name.trim()
  const sizes = clean(input.sizes)
  const colours = clean(input.colours)

  if (!name) throw new Error('Enter a product name.')
  if (!sizes.length || !colours.length) throw new Error('Enter at least one size and one colour.')
  if (!(input.mrp > 0)) throw new Error('Enter the MRP.')
  if (input.salePrice < 0 || input.cost < 0) throw new Error('Prices cannot be negative.')
  if (input.salePrice > input.mrp) throw new Error(SALE_OVER_MRP)
  if (!db.prepare('SELECT 1 FROM categories WHERE id=? AND is_service=0').get(input.categoryId)) throw new Error('Choose a category.')
  const bunchSize = input.bunchSize ?? null
  if (bunchSize !== null && (!Number.isInteger(bunchSize) || bunchSize < 2 || bunchSize > 500)) throw new Error('Pieces per bunch: a whole number from 2 to 500.')
  const gstRate = input.gstRate ?? null
  if (gstRate !== null && !(Number.isInteger(gstRate) && gstRate >= 0 && gstRate <= 28)) throw new Error('GST must be a whole number from 0 to 28.')
  if (productNameTaken(name)) throw new Error('A product with this name already exists. Use a different name.')
  const supplierId = input.supplierId || null
  if (supplierId && !db.prepare('SELECT 1 FROM suppliers WHERE id=?').get(supplierId)) throw new Error('Supplier not found.')
  // photos: one per colour, optional. Checked first so a bad photo never leaves a half-saved product.
  const photos = Object.entries(input.photos ?? {}).filter(([, file]) => file)
  for (const [colour, file] of photos) {
    if (!colours.includes(colour)) throw new Error('A photo refers to a colour that is not on this product.')
    assertTemp(file)
  }

  const variants: VariantSpec[] = []
  for (const colour of colours)
    for (const size of sizes)
      variants.push({ size, colour, mrp: input.mrp, salePrice: input.salePrice, cost: input.cost, qty: Math.max(0, Math.floor(Number(input.opening[`${colour}|${size}`] ?? 0))) })
  const billFile = supplierId ? input.supplierBillFile || null : null
  if (billFile) {
    assertTemp(billFile, true)
    if (!variants.some((v) => v.qty > 0)) throw new Error('The supplier bill is saved with the opening stock. Type the pieces you received, or remove the bill file.')
  }
  // kept only when it really gives the sale price
  const d = input.discount
  const discount = d && (d.kind === 'percent' || d.kind === 'flat') && discountedPrice(input.mrp, d.kind, d.value) === input.salePrice ? d : null
  const made = insertProduct(actor.id, { discount, name, internalName: input.internalName, brand: input.brand, categoryId: input.categoryId, trackSerials: !!input.trackSerials, gstRate, bunchSize }, variants, 'product', supplierId ? { supplierId, billNo: (input.supplierBillNo ?? '').trim(), billFile } : undefined)
  for (const [colour, file] of photos) attachPhoto(made.id, colour, file)
  return made
}

const MAX_PHOTO_BYTES = 8 * 1024 * 1024

/**
 * The screen decodes and shrinks the picture (so every common format works) and sends JPEG bytes.
 * Here we only check they really are a JPEG of sane size, then keep them as a temporary file.
 */
export function savePhotoBytes(bytes: Uint8Array): { file: string; dataUrl: string } {
  requireRole('owner', 'manager')
  if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('That file could not be read as a photo.')
  if (bytes.length > MAX_PHOTO_BYTES) throw new Error('That photo is too large.')
  const file = saveTemp(Buffer.from(bytes))
  return { file, dataUrl: readDataUrl(file)! }
}

/* ---------- photos: one per colour, shared by every size of that colour ---------- */

const fileStillUsed = (file: string): boolean => !!getDb().prepare('SELECT 1 FROM product_photos WHERE file_path=?').get(file)

/** Gives a chosen (temporary) photo to one colour of a product, replacing that colour's earlier photo. */
function attachPhoto(productId: string, colour: string, tmpName: string): void {
  const db = getDb()
  const old = db.prepare('SELECT id,file_path FROM product_photos WHERE product_id=? AND colour=?').get(productId, colour) as { id: string; file_path: string } | undefined

  // <productId>-<colour>.jpg; if another colour of this product already owns that name (e.g. "Dark Blue" and "dark-blue"), add -2, -3 …
  const base = `${productId}-${slug(colour)}`
  let file = `${base}.jpg`
  for (let n = 2; db.prepare('SELECT 1 FROM product_photos WHERE file_path=? AND NOT (product_id=? AND colour=?)').get(file, productId, colour); n++) file = `${base}-${n}.jpg`

  promoteAs(tmpName, file)
  const now = new Date().toISOString()
  if (old) db.prepare('UPDATE product_photos SET file_path=?, updated_at=? WHERE id=?').run(file, now, old.id)
  else {
    const order = (db.prepare('SELECT DISTINCT colour FROM variants WHERE product_id=? ORDER BY rowid').all(productId) as { colour: string }[]).findIndex((c) => c.colour === colour)
    db.prepare('INSERT INTO product_photos (id,product_id,colour,file_path,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').run(randomUUID(), productId, colour, file, Math.max(0, order), now, now)
  }
  // the old file may be shared (photos carried over from before this feature): only delete it when nobody uses it any more
  if (old && old.file_path !== file && !fileStillUsed(old.file_path)) removeFile(old.file_path)
}

/** The photos a product has, one per colour that has one. Colours without a photo are simply absent. */
export function listProductPhotos(productId: string): ProductPhotoDto[] {
  current()
  const rows = getDb().prepare('SELECT colour,file_path AS file FROM product_photos WHERE product_id=? ORDER BY sort_order, colour').all(productId) as { colour: string; file: string }[]
  return rows.map((r) => ({ colour: r.colour, file: r.file, dataUrl: readDataUrl(r.file) }))
}

/** `tmpName` comes from the photo chooser. */
export function setColourPhoto(productId: string, colour: string, tmpName: string): void {
  const actor = requireRole('owner', 'manager')
  if (!getDb().prepare('SELECT 1 FROM products WHERE id=?').get(productId)) throw new Error('Product not found.')
  if (!getDb().prepare('SELECT 1 FROM variants WHERE product_id=? AND colour=?').get(productId, colour)) throw new Error(`This product has no colour "${colour}".`)
  attachPhoto(productId, colour, tmpName)
  audit(actor.id, 'product_photo', { id: productId, colour })
}

export function removeColourPhoto(productId: string, colour: string): void {
  const actor = requireRole('owner', 'manager')
  const db = getDb()
  const old = db.prepare('SELECT id,file_path FROM product_photos WHERE product_id=? AND colour=?').get(productId, colour) as { id: string; file_path: string } | undefined
  if (!old) throw new Error(`There is no photo for "${colour}".`)
  db.prepare('DELETE FROM product_photos WHERE id=?').run(old.id)
  if (!fileStillUsed(old.file_path)) removeFile(old.file_path)
  audit(actor.id, 'product_photo_remove', { id: productId, colour })
}

/** The photo of the colour of one item (what Billing shows for a scanned item), or null. */
export function variantPhoto(variantId: string): string | null {
  current()
  const r = getDb()
    .prepare('SELECT pp.file_path AS file FROM variants v JOIN product_photos pp ON pp.product_id=v.product_id AND pp.colour=v.colour WHERE v.id=?')
    .get(variantId) as { file: string } | undefined
  return readDataUrl(r?.file ?? null)
}

export function createCategory(input: NewCategoryInput): CategoryDto {
  const actor = requireRole('owner', 'manager')
  const name = input.name.trim()
  if (!name) throw new Error('Enter the category name.')
  if (getDb().prepare('SELECT 1 FROM categories WHERE lower(name)=lower(?)').get(name)) throw new Error('A category with this name already exists.')
  const icon = input.icon && isGarment(input.icon) ? input.icon : garmentFor(name)
  const c: CategoryDto = {
    id: randomUUID(), name, hsn: input.hsn.trim(), icon,
    mode: input.gst === 'auto' ? 'auto' : 'fixed', rate: input.gst === 'auto' ? 0 : input.gst
  }
  getDb().prepare('INSERT INTO categories (id,name,hsn,gst_mode,gst_rate,is_service,icon) VALUES (?,?,?,?,?,0,?)').run(c.id, c.name, c.hsn, c.mode, c.rate, c.icon)
  audit(actor.id, 'category_create', { id: c.id })
  return c
}

/**
 * Delete a category. Refused while any product (archived ones too) is in it: move those products to another category first
 * (their bills and stock keep the category they were sold under). Customers' remembered sizes for the category go with it.
 */
export function deleteCategory(id: string): void {
  const actor = requireRole('owner', 'manager')
  const db = getDb()
  const c = db.prepare('SELECT name,is_service AS service FROM categories WHERE id=?').get(id) as { name: string; service: number } | undefined
  if (!c) throw new Error('Category not found.')
  if (c.service) throw new Error('This category is used by the alteration charges and cannot be deleted.')
  const n = (db.prepare('SELECT COUNT(*) AS n FROM products WHERE category_id=?').get(id) as { n: number }).n
  if (n) throw new Error(`${n} product${n === 1 ? ' is' : 's are'} in ${c.name}. Move ${n === 1 ? 'it' : 'them'} to another category first (Products → open the product → Category), then delete.`)
  db.transaction(() => {
    db.prepare('DELETE FROM customer_sizes WHERE category_id=?').run(id)
    db.prepare('DELETE FROM categories WHERE id=?').run(id)
  })()
  audit(actor.id, 'category_delete', { id, name: c.name })
}

/** Change the "type of item" picture of a category. */
export function setCategoryIcon(id: string, icon: string): void {
  const actor = requireRole('owner', 'manager')
  if (!isGarment(icon)) throw new Error('Choose one of the pictures.')
  const r = getDb().prepare('UPDATE categories SET icon=? WHERE id=? AND is_service=0').run(icon, id)
  if (!r.changes) throw new Error('Category not found.')
  audit(actor.id, 'category_icon', { id, icon })
}

/** GST % and discount are optional: left out (undefined) they stay as they are; null clears them (GST then follows the category). */
export function updateProduct(id: string, patch: { name: string; internalName?: string; brand: string; categoryId: string; gstRate?: number | null; discount?: { kind: 'percent' | 'flat'; value: number } | null }): void {
  const actor = requireRole('owner', 'manager')
  const name = patch.name.trim()
  if (!name) throw new Error('Enter a product name.')
  const dup = getDb().prepare('SELECT 1 FROM products WHERE lower(name)=lower(?) AND active=1 AND id<>?').get(name, id)
  if (dup) throw new Error('A product with this name already exists.')
  const internal = patch.internalName === undefined ? null : cleanInternal(patch.internalName) // not sent = keep it
  const db = getDb()
  if (!db.prepare('SELECT 1 FROM categories WHERE id=? AND is_service=0').get(patch.categoryId)) throw new Error('Choose a category.')
  const g = patch.gstRate
  if (g !== undefined && g !== null && !(Number.isInteger(g) && g >= 0 && g <= 28)) throw new Error('GST must be a whole number from 0 to 28.')
  db.transaction(() => {
    db.prepare('UPDATE products SET name=?,internal_name=COALESCE(?,internal_name),brand=?,category_id=? WHERE id=?').run(name, internal, patch.brand.trim(), patch.categoryId, id)
    if (g !== undefined) db.prepare('UPDATE products SET gst_rate=? WHERE id=?').run(g, id)
    if (patch.discount !== undefined) {
      // kept only while it really gives the sale price of every item (as when the product is made)
      const d = patch.discount
      const rows = db.prepare('SELECT mrp,sale_price AS sale FROM variants WHERE product_id=?').all(id) as { mrp: number; sale: number }[]
      const ok = d && (d.kind === 'percent' || d.kind === 'flat') && rows.length > 0 && rows.every((r) => discountedPrice(r.mrp, d.kind, d.value) === r.sale)
      db.prepare('UPDATE products SET disc_kind=?,disc_value=? WHERE id=?').run(ok ? d.kind : '', ok ? d.value : 0, id)
    }
  })()
  audit(actor.id, 'product_update', { id })
}

/** Changing a price needs the "can change price" permission (owner always has it). */
export function updatePrices(variantId: string, mrp: number, salePrice: number, cost?: number): void {
  const actor = current()
  if (!(actor.role === 'owner' || actor.role === 'manager' || actor.canChangePrice)) throw new Error('You are not allowed to change prices.')
  if (!(mrp > 0) || salePrice < 0) throw new Error('Enter valid prices.')
  if (salePrice > mrp) throw new Error(SALE_OVER_MRP)
  const old = getDb().prepare('SELECT mrp,sale_price AS sale,cost FROM variants WHERE id=?').get(variantId) as { mrp: number; sale: number; cost: number } | undefined
  if (!old) throw new Error('Item not found.')
  // what the shop paid: only the owner and the manager see or change it
  const newCost = cost === undefined || cost === old.cost ? old.cost : cost
  if (newCost !== old.cost) {
    if (!(actor.role === 'owner' || actor.role === 'manager')) throw new Error('You are not allowed to change the cost.')
    if (!(newCost >= 0)) throw new Error('The cost cannot be negative.')
  }
  getDb().prepare('UPDATE variants SET mrp=?,sale_price=?,cost=? WHERE id=?').run(mrp, salePrice, newCost, variantId)
  audit(actor.id, 'price_change', { variantId, from: old, to: { mrp, sale: salePrice, cost: newCost } })
}

const samePart = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Adds colours and/or sizes to a product that already exists. Every colour × size the product does not have yet becomes an
 * item (with its own barcode), priced like the product's items of the same colour (else the same size, else the first item).
 * `opening` is the pieces received now, keyed "colour|size". Nothing already there changes.
 */
export function addVariants(productId: string, input: { colours: string[]; sizes: string[]; pairs?: [string, string][]; opening?: Record<string, number> }): { variantIds: string[] } {
  const actor = requireRole('owner', 'manager')
  const db = getDb()
  if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(productId)) throw new Error('Product not found.')
  const have = db.prepare('SELECT colour,size,mrp,sale_price AS sale,cost FROM variants WHERE product_id=? AND active=1 ORDER BY rowid').all(productId) as { colour: string; size: string; mrp: number; sale: number; cost: number }[]
  if (!have.length) throw new Error('This product has no items to copy the prices from.')
  const addC = clean(input.colours ?? []), addS = clean(input.sizes ?? [])
  if (!addC.length && !addS.length) throw new Error('Enter a colour or a size to add.')
  for (const t of [...addC, ...addS]) if (t.length > 30) throw new Error('A colour or size can be at most 30 characters.')
  // a colour or size typed in other capitals is the one the product already has
  const merge = (now: string[], more: string[]): string[] => { const out = [...now]; for (const m of more) if (!out.some((o) => samePart(o, m))) out.push(m); return out }
  const colours = merge([...new Set(have.map((v) => v.colour))], addC)
  const sizes = merge([...new Set(have.map((v) => v.size))], addS)
  const spelled = (list: string[], t: string): string => list.find((o) => samePart(o, t)) ?? t
  const made: { colour: string; size: string; mrp: number; sale: number; cost: number; qty: number }[] = []
  // items hidden earlier (removed colour or size) come back instead of being made twice
  const hidden = db.prepare('SELECT id,colour,size FROM variants WHERE product_id=? AND active=0').all(productId) as { id: string; colour: string; size: string }[]
  const back: { id: string; qty: number }[] = []
  // with explicit pairs only those colour+size items are made; otherwise every new colour/size is combined with all the others
  const combos: [string, string][] = input.pairs ? input.pairs.map(([c, s]) => [c.trim(), s.trim()] as [string, string]).filter(([c, s]) => c && s) : colours.flatMap((c) => sizes.map((s) => [c, s] as [string, string]))
  for (const [colour, size] of combos) {
    if (have.some((v) => samePart(v.colour, colour) && samePart(v.size, size))) continue
    const typed0 = Object.entries(input.opening ?? {}).find(([k]) => { const [c, s] = k.split('|'); return samePart(c ?? '', colour) && samePart(s ?? '', size) })
    const old = hidden.find((v) => samePart(v.colour, colour) && samePart(v.size, size))
    if (old) { back.push({ id: old.id, qty: Math.max(0, Math.floor(Number(typed0?.[1] ?? 0)) || 0) }); continue }
    const like = have.find((v) => samePart(v.colour, colour)) ?? have.find((v) => samePart(v.size, size)) ?? have[0]!
    const typed = Object.entries(input.opening ?? {}).find(([k]) => { const [c, s] = k.split('|'); return samePart(c ?? '', colour) && samePart(s ?? '', size) })
    made.push({ colour: spelled(colours, colour), size: spelled(sizes, size), mrp: like.mrp, sale: like.sale, cost: like.cost, qty: Math.max(0, Math.floor(Number(typed?.[1] ?? 0)) || 0) })
  }
  if (!made.length && !back.length) throw new Error('This product already has every colour and size you typed.')
  const at = new Date().toISOString()
  const variantIds: string[] = []
  db.transaction(() => {
    for (const b of back) {
      db.prepare('UPDATE variants SET active=1 WHERE id=?').run(b.id)
      variantIds.push(b.id)
      if (b.qty > 0) {
        addMove({ variantId: b.id, qty: b.qty, type: 'opening', ref: 'product', reason: 'Opening stock', staffId: actor.id, at })
        receiveBunches(b.id, b.qty, null, { staffId: actor.id, ref: 'opening stock', at })
      }
    }
    const ins = db.prepare('INSERT INTO variants (id,product_id,size,colour,barcode,mrp,sale_price,cost) VALUES (?,?,?,?,?,?,?,?)')
    for (const v of made) {
      const vid = randomUUID()
      ins.run(vid, productId, v.size, v.colour, nextBarcode(), v.mrp, v.sale, v.cost)
      variantIds.push(vid)
      if (v.qty > 0) {
        addMove({ variantId: vid, qty: v.qty, type: 'opening', ref: 'product', reason: 'Opening stock', staffId: actor.id, at })
        receiveBunches(vid, v.qty, null, { staffId: actor.id, ref: 'opening stock', at })
      }
    }
    audit(actor.id, 'product_variants_add', { id: productId, added: variantIds.length })
  })()
  return { variantIds }
}

/**
 * Renames a colour or a size of one product (all its items change together, and a colour keeps its photo). Bills already made
 * keep the old name. Merging into another colour or size the product has is refused: those are different items with their own stock.
 */
export function renameVariantPart(productId: string, kind: 'colour' | 'size', from: string, to: string): void {
  const actor = requireRole('owner', 'manager')
  const db = getDb()
  const name = String(to ?? '').trim()
  if (kind !== 'colour' && kind !== 'size') throw new Error('Choose a colour or a size.')
  if (!name) throw new Error(`Enter the ${kind}.`)
  if (name.length > 30) throw new Error('A colour or size can be at most 30 characters.')
  const col = kind === 'colour' ? 'colour' : 'size' // fixed words, never user text
  const rows = db.prepare(`SELECT DISTINCT ${col} AS v FROM variants WHERE product_id=?`).all(productId) as { v: string }[]
  if (!rows.some((r) => r.v === from)) throw new Error(`This product has no ${kind} "${from}".`)
  if (rows.some((r) => r.v !== from && samePart(r.v, name))) throw new Error(`This product already has the ${kind} "${rows.find((r) => samePart(r.v, name))!.v}".`)
  if (name === from) return
  db.transaction(() => {
    db.prepare(`UPDATE variants SET ${col}=? WHERE product_id=? AND ${col}=?`).run(name, productId, from)
    if (kind === 'colour') db.prepare('UPDATE product_photos SET colour=? WHERE product_id=? AND colour=?').run(name, productId, from)
    audit(actor.id, 'product_part_rename', { id: productId, kind, from, to: name })
  })()
}

/**
 * Removes one colour or one size from a product (Edit product → ✕). Needs at least one colour and one size left, and no stock in the
 * items going: take the pieces out first. Items nothing was ever recorded for are deleted for good; the others are only hidden (they disappear from
 * billing, stock and this product, while old bills, reports and stock history stay complete). Adding the same colour or size again brings the hidden items back.
 */
export function removeVariantPart(productId: string, kind: 'colour' | 'size', value: string): { how: 'deleted' | 'hidden'; items: number } {
  const actor = requireRole('owner', 'manager')
  const db = getDb()
  if (kind !== 'colour' && kind !== 'size') throw new Error('Choose a colour or a size.')
  const col = kind === 'colour' ? 'colour' : 'size' // fixed words, never user text
  const all = db.prepare('SELECT id,colour,size FROM variants WHERE product_id=? AND active=1').all(productId) as { id: string; colour: string; size: string }[]
  if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(productId)) throw new Error('Product not found.')
  const going = all.filter((v) => v[col] === value)
  if (!going.length) throw new Error(`This product has no ${kind} "${value}".`)
  if (going.length === all.length) throw new Error(`A product needs at least one ${kind}. To remove the whole product, archive or delete it.`)
  const vids = going.map((v) => v.id)
  const inV = vids.map(() => '?').join(',')
  const stock = (db.prepare(`SELECT COALESCE(SUM(qty),0) AS n FROM stock_moves WHERE variant_id IN (${inV})`).get(...vids) as { n: number }).n
  if (stock !== 0) throw new Error(`${value} still has ${stock} ${Math.abs(stock) === 1 ? 'piece' : 'pieces'} in stock. Take them out first (Master → Purchase out), then remove it.`)
  const { history, purchases } = variantHistory(vids)
  const photo = kind === 'colour' ? (db.prepare('SELECT file_path AS f FROM product_photos WHERE product_id=? AND colour=?').get(productId, value) as { f: string } | undefined)?.f : undefined
  let photoGone = false
  db.transaction(() => {
    if (history) db.prepare(`UPDATE variants SET active=0 WHERE id IN (${inV})`).run(...vids)
    else {
      wipeVariantRecords(vids, purchases)
      db.prepare(`DELETE FROM variants WHERE id IN (${inV})`).run(...vids)
      // the colour's photo goes with its last item (hidden items keep it, for when the colour comes back)
      if (kind === 'colour' && !db.prepare('SELECT 1 FROM variants WHERE product_id=? AND colour=?').get(productId, value)) { db.prepare('DELETE FROM product_photos WHERE product_id=? AND colour=?').run(productId, value); photoGone = true }
    }
    audit(actor.id, 'product_part_remove', { id: productId, kind, value, how: history ? 'hidden' : 'deleted', items: vids.length })
  })()
  if (photoGone && photo && !fileStillUsed(photo)) removeFile(photo)
  return { how: history ? 'hidden' : 'deleted', items: vids.length }
}

/** Remove one item (one colour+size row) from a product: deleted for good if nothing was ever recorded for it, else hidden. Refused while it has stock or if it is the product's last item. */
export function removeVariantItem(variantId: string): { how: 'deleted' | 'hidden' } {
  const actor = requireRole('owner', 'manager')
  const db = getDb()
  const v = db.prepare('SELECT id,product_id AS pid,colour,size FROM variants WHERE id=? AND active=1').get(variantId) as { id: string; pid: string; colour: string; size: string } | undefined
  if (!v) throw new Error('Item not found.')
  const left = (db.prepare('SELECT COUNT(*) AS n FROM variants WHERE product_id=? AND active=1').get(v.pid) as { n: number }).n
  if (left <= 1) throw new Error('A product needs at least one item. To remove the whole product, archive or delete it.')
  const stock = (db.prepare('SELECT COALESCE(SUM(qty),0) AS n FROM stock_moves WHERE variant_id=?').get(v.id) as { n: number }).n
  if (stock !== 0) throw new Error(`${v.colour} ${v.size} still has ${stock} ${Math.abs(stock) === 1 ? 'piece' : 'pieces'} in stock. Take them out first (Master → Purchase out), then remove it.`)
  const { history, purchases } = variantHistory([v.id])
  const photo = (db.prepare('SELECT file_path AS f FROM product_photos WHERE product_id=? AND colour=?').get(v.pid, v.colour) as { f: string } | undefined)?.f
  let photoGone = false
  db.transaction(() => {
    if (history) db.prepare('UPDATE variants SET active=0 WHERE id=?').run(v.id)
    else {
      wipeVariantRecords([v.id], purchases)
      db.prepare('DELETE FROM variants WHERE id=?').run(v.id)
      if (!db.prepare('SELECT 1 FROM variants WHERE product_id=? AND colour=?').get(v.pid, v.colour)) { db.prepare('DELETE FROM product_photos WHERE product_id=? AND colour=?').run(v.pid, v.colour); photoGone = true }
    }
    audit(actor.id, 'product_item_remove', { id: v.pid, variantId: v.id, how: history ? 'hidden' : 'deleted' })
  })()
  if (photoGone && photo && !fileStillUsed(photo)) removeFile(photo)
  return { how: history ? 'hidden' : 'deleted' }
}

export function setBrandBarcode(variantId: string, code: string): void {
  const actor = requireRole('owner', 'manager', 'store')
  const c = code.trim() || null
  if (c) {
    const clash = getDb().prepare('SELECT 1 FROM variants WHERE (barcode=? OR brand_barcode=?) AND id<>?').get(c, c, variantId)
    if (clash) throw new Error('That barcode is already used by another item.')
  }
  getDb().prepare('UPDATE variants SET brand_barcode=? WHERE id=?').run(c, variantId)
  audit(actor.id, 'brand_barcode', { variantId })
}

export function archiveProduct(id: string): void {
  const actor = requireRole('owner', 'manager')
  getDb().prepare('UPDATE products SET active=0 WHERE id=?').run(id)
  audit(actor.id, 'product_archive', { id })
}

/**
 * Delete a product for good: only one made by mistake, with nothing recorded against it but its opening stock (no bill, no
 * return, no stock-out or count, no stock-in other than the supplier purchase made with the opening stock, no piece sold or moved).
 * Anything with history is refused: archive it instead, so bills and reports stay complete.
 */
/**
 * Whether anything is recorded against these items besides their opening stock: a bill, a stock-out, a count, any stock move other than
 * the opening stock, a piece that left the shop, or a supplier purchase that also holds other items. `purchases` = the stock-ins that hold only these items
 * (the opening-stock purchase made in Add product), which go with them.
 */
function variantHistory(vids: string[]): { history: boolean; purchases: string[] } {
  const db = getDb()
  const inV = vids.length ? vids.map(() => '?').join(',') : "''"
  const count = (sql: string): number => (db.prepare(sql).get(...vids) as { n: number }).n
  const purchases = (db.prepare(`SELECT DISTINCT purchase_id AS id FROM purchase_lines WHERE variant_id IN (${inV})`).all(...vids) as { id: string }[]).map((r) => r.id)
  const shared = purchases.some((pid) => (db.prepare(`SELECT COUNT(*) AS n FROM purchase_lines WHERE purchase_id=? AND variant_id NOT IN (${inV})`).get(pid, ...vids) as { n: number }).n > 0)
  const history =
    count(`SELECT COUNT(*) AS n FROM bill_lines WHERE variant_id IN (${inV})`) > 0 ||
    count(`SELECT COUNT(*) AS n FROM stock_out_lines WHERE variant_id IN (${inV})`) > 0 ||
    count(`SELECT COUNT(*) AS n FROM stock_count_lines WHERE variant_id IN (${inV})`) > 0 ||
    count(`SELECT COUNT(*) AS n FROM stock_moves WHERE variant_id IN (${inV}) AND type<>'opening'`) > 0 ||
    count(`SELECT COUNT(*) AS n FROM pieces WHERE variant_id IN (${inV}) AND status<>'in_stock'`) > 0 ||
    shared
  return { history, purchases }
}

/** Deletes what is recorded for items with no history (see variantHistory), the items themselves excepted. Call inside a transaction. */
function wipeVariantRecords(vids: string[], purchases: string[]): void {
  if (!vids.length) return
  const db = getDb()
  const inV = vids.map(() => '?').join(',')
  db.prepare(`DELETE FROM piece_events WHERE piece_id IN (SELECT id FROM pieces WHERE variant_id IN (${inV}))`).run(...vids)
  db.prepare(`DELETE FROM pieces WHERE variant_id IN (${inV})`).run(...vids)
  db.prepare(`DELETE FROM bunches WHERE variant_id IN (${inV})`).run(...vids)
  db.prepare(`DELETE FROM stock_moves WHERE variant_id IN (${inV})`).run(...vids)
  db.prepare(`DELETE FROM purchase_lines WHERE variant_id IN (${inV})`).run(...vids)
  for (const pid of purchases) db.prepare('DELETE FROM purchases WHERE id=?').run(pid)
}

export function deleteProduct(id: string): void {
  const actor = requireRole('owner', 'manager')
  const db = getDb()
  const p = db.prepare('SELECT name FROM products WHERE id=?').get(id) as { name: string } | undefined
  if (!p) throw new Error('Product not found.')
  const vids = (db.prepare('SELECT id FROM variants WHERE product_id=?').all(id) as { id: string }[]).map((v) => v.id)
  const { history, purchases } = variantHistory(vids)
  if (history) throw new Error(`${p.name} has bills or stock records, so it cannot be deleted without breaking your history. Archive it instead: it is hidden from billing and stock.`)
  const files = (db.prepare('SELECT file_path AS f FROM product_photos WHERE product_id=?').all(id) as { f: string }[]).map((r) => r.f)
  const billFiles = purchases.map((pid) => (db.prepare('SELECT bill_file AS f FROM purchases WHERE id=?').get(pid) as { f: string | null } | undefined)?.f).filter((f): f is string => !!f)
  db.transaction(() => {
    wipeVariantRecords(vids, purchases)
    db.prepare('DELETE FROM product_photos WHERE product_id=?').run(id)
    db.prepare('DELETE FROM variants WHERE product_id=?').run(id)
    db.prepare('DELETE FROM products WHERE id=?').run(id)
  })()
  for (const f of files) if (!fileStillUsed(f)) removeFile(f)
  for (const f of billFiles) removeFile(f)
  audit(actor.id, 'product_delete', { id, name: p.name })
}

export function restoreProduct(id: string): void {
  const actor = requireRole('owner', 'manager')
  const p = getDb().prepare('SELECT name FROM products WHERE id=?').get(id) as { name: string } | undefined
  if (!p) throw new Error('Product not found.')
  const clash = getDb().prepare('SELECT 1 FROM products WHERE lower(name)=lower(?) AND active=1 AND id<>?').get(p.name, id)
  if (clash) throw new Error('Another product with this name exists now. Rename that one first.')
  getDb().prepare('UPDATE products SET active=1 WHERE id=?').run(id)
  audit(actor.id, 'product_restore', { id })
}

/**
 * Switches serial numbers on or off for a product. Switching on gives every piece in stock its own serial (stock
 * numbers stay the same); those pieces need new stickers before they can be sold by scanning. Switching off keeps the
 * pieces on record, and switching on again brings them back in line with the stock.
 */
/**
 * Serial numbers are the rule for every product (the paper, section 8): any product still on quantity-only is switched on and
 * every piece in its stock gets a serial, so the stock numbers stay the same. Safe to run at every start: it does nothing
 * once all products are on. Returns how many products were switched on.
 */
export function enableSerialsEverywhere(): { products: number; newSerials: number } {
  const db = getDb()
  const staffId = (db.prepare("SELECT id FROM staff WHERE role='owner' ORDER BY rowid LIMIT 1").get() as { id: string } | undefined)?.id ?? null
  const off = db.prepare('SELECT id FROM products WHERE track_serials=0').all() as { id: string }[]
  let created = 0
  db.transaction(() => {
    for (const p of off) {
      db.prepare('UPDATE products SET track_serials=1 WHERE id=?').run(p.id)
      for (const v of db.prepare('SELECT id FROM variants WHERE product_id=?').all(p.id) as { id: string }[]) created += syncPieces(v.id, staffId as string).created
    }
    if (off.length) audit(staffId, 'serials_everywhere', { products: off.length, created })
  })()
  return { products: off.length, newSerials: created }
}

export function setTrackSerials(productId: string, on: boolean): { newSerials: number } {
  const actor = requireRole('owner', 'manager')
  const db = getDb()
  if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(productId)) throw new Error('Product not found.')
  let created = 0
  db.transaction(() => {
    db.prepare('UPDATE products SET track_serials=? WHERE id=?').run(on ? 1 : 0, productId)
    if (on) for (const v of db.prepare('SELECT id FROM variants WHERE product_id=?').all(productId) as { id: string }[]) created += syncPieces(v.id, actor.id).created
    audit(actor.id, 'serials_toggle', { id: productId, on, created })
  })()
  return { newSerials: created }
}
