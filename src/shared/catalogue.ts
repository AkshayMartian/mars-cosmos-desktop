import type { Paise } from './money'
import type { GstRule } from './types'

/** Data shapes that cross the IPC boundary. Money is always paise. */
export interface CategoryDto extends GstRule {
  id: string
  name: string
  hsn: string
  /** the "type of item" picture for items without a photo: a key of GARMENTS (never empty: guessed from the name when none was chosen) */
  icon: string
}

export interface ProductListRow {
  id: string
  name: string
  /** the shop's own name or code ('' = none) */
  internalName: string
  brand: string
  categoryId: string
  categoryName: string
  /** the category's "type of item" picture, shown when the product has no photo */
  categoryIcon: string
  sizes: string[]
  colours: string[]
  stock: number
  mrp: Paise
  /** Lowest and highest cost of its items; null when the signed-in user may not see costs (only owner and manager can). */
  cost: Paise | null
  costMax: Paise | null
  /** One entry per size and colour, for the stock matrix on the product card. */
  variants: { id: string; size: string; colour: string; stock: number; minStock: number; cost: Paise | null }[]
}

export interface VariantDto {
  id: string
  productId: string
  size: string
  colour: string
  barcode: string
  brandBarcode: string | null
  mrp: Paise
  salePrice: Paise
  cost: Paise
  minStock: number
  stock: number
}

export interface ProductDetail {
  id: string
  name: string
  internalName: string
  brand: string
  categoryId: string
  active: boolean
  /** every piece has its own serial number (Billing then scans pieces, not just barcodes) */
  trackSerials: boolean
  /** GST % set on this product (0 to 28); null = it follows the category's rule */
  gstRate: number | null
  /** the discount on the MRP that gave the sale price, if one is kept */
  discount: { kind: 'percent' | 'flat'; value: number } | null
  variants: VariantDto[]
}

export interface NewProductInput {
  name: string
  /** the discount on the MRP that gave the sale price, if one was typed */
  discount?: { kind: 'percent' | 'flat'; value: number } | null
  internalName?: string
  brand: string
  categoryId: string
  mrp: Paise
  salePrice: Paise
  cost: Paise
  sizes: string[]
  colours: string[]
  /** give every piece its own serial number */
  trackSerials?: boolean
  /** GST % for this product (0 to 28). Left out / null = follow the category's rule */
  gstRate?: number | null
  /** pieces per bunch (2 or more): the opening stock is packed into bunches of this size, each with ONE barcode; any rest stays single pieces */
  bunchSize?: number | null
  /** optional: who the opening stock was bought from (and their bill no). With a supplier, the opening stock is also recorded as a purchase from them, so Stock in history and the product's "Bought from" show it */
  supplierId?: string | null
  supplierBillNo?: string
  /** the supplier's bill file (stock:saveBill), kept on the opening-stock purchase */
  supplierBillFile?: string | null
  /** opening stock keyed "colour|size" */
  opening: Record<string, number>
  /** photo per colour: { colour: file name returned by the photo chooser }. Optional; every colour may have its own */
  photos?: Record<string, string>
}

export interface VariantSearchRow {
  id: string
  label: string
  barcode: string
  salePrice: Paise
  cost: Paise
  stock: number
  /** serial numbers are on: pieces are chosen by scanning their stickers */
  tracked: boolean
}

/** A piece found by scanning its sticker in Stock out / Adjust. */
export interface PieceScan { variant: VariantSearchRow; serial: string }

export interface StockRow {
  variantId: string
  label: string
  /** serial numbers are on for this item */
  tracked: boolean
  barcode: string
  qty: number
  minStock: number
  costValue: Paise
}

export interface MoveRow {
  at: string
  type: string
  qty: number
  ref: string | null
  reason: string | null
  staff: string | null
}

/** What the Add / Edit supplier dialog sends. */
export interface SupplierInput {
  name: string
  mobile?: string
  gstin?: string
  address?: string
}

/** One bill of a supplier, as the Suppliers screen shows it. Money is null for store staff. */
export interface SupplierBill {
  purchaseId: string
  billNo: string | null
  billDate: string | null
  /** when it was entered */
  at: string
  qty: number
  total: number | null
  /** what was uploaded: a photo, a PDF, or nothing */
  file: 'jpg' | 'pdf' | null
  lines: { label: string; qty: number; cost: number | null }[]
}

export interface SupplierDto {
  id: string
  name: string
  mobile: string | null
  gstin: string | null
  address: string | null
}

export interface StockInInput {
  supplierId: string | null
  billNo: string
  billDate: string
  lines: { variantId: string; qty: number; cost: Paise; /** pack the pieces received into bunches of this size (2 or more) */ bunchSize?: number }[]
  /** the supplier's bill, uploaded beforehand (stock:saveBill gives the name) */
  billFile?: string | null
  /** the same supplier bill number was already entered: save anyway (the owner confirmed) */
  allowDuplicate?: boolean
  /** due date (YYYY-MM-DD), what was paid so far, the expense charge (freight etc.) added to the total, and notes: all optional */
  dueDate?: string
  paid?: Paise
  expense?: Paise
  notes?: string
}

/** A purchase bill saved as a draft: nothing is added to stock; it is only listed. */
export interface PurchaseDraftInput {
  supplierId: string | null
  billNo: string
  dueDate?: string
  paid?: Paise
  expense?: Paise
  notes?: string
  /** pieces and items entered, and the total of the lines (without the expense) */
  pcs: number
  items: number
  subtotal: Paise
}

/** Start of the refusal when a supplier bill number was entered before; the screen asks "save anyway?" */
export const DUPLICATE_PURCHASE = 'Duplicate purchase:'

/** One stock-in line of a product: who it was bought from, when, how many (cost only for the owner and manager). */
export interface ProductPurchaseRow {
  at: string
  supplier: string | null
  billNo: string | null
  colour: string
  size: string
  qty: number
  cost: Paise | null
  purchaseId: string
  supplierId: string | null
  /** a supplier bill file is attached */
  hasBill: boolean
}

export interface PurchaseRow {
  hasBill: boolean
  id: string
  supplier: string | null
  billNo: string | null
  at: string
  qty: number
  total: Paise
  /** still to pay the supplier */
  due: Paise
  /** a draft added no stock */
  status: 'paid' | 'open' | 'draft'
}

/** The photo of one colour of a product (all sizes of that colour share it). */
export interface ProductPhotoDto {
  colour: string
  /** stored file name, e.g. 0123…-blue.jpg */
  file: string
  dataUrl: string | null
}

export interface NewCategoryInput {
  name: string
  hsn: string
  /** 'auto' = clothing (5% up to Rs 2,500 per piece, else 18%); otherwise a fixed rate */
  gst: 'auto' | 5 | 12 | 18
  /** "type of item" picture (a key of GARMENTS); left out = guessed from the name */
  icon?: string
}

export interface ImportRowDto {
  row: number
  product: string
  size: string
  colour: string
  qty: number
  /** null = good row; otherwise why the row is skipped */
  error: string | null
}

export interface ImportPreview {
  token: string
  fileName: string
  rows: ImportRowDto[]
  goodRows: number
  goodPieces: number
}

export interface ImportResult {
  products: number
  items: number
  pieces: number
  /** the items just created, so labels can be printed for them */
  variantIds: string[]
}

export const variantLabel = (name: string, colour: string, size: string): string =>
  `${name} · ${colour}${size && size !== 'Free' ? ' · ' + size : ''}`
