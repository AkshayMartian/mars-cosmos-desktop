/**
 * Writes two Excel files for trying "Items > Import from Excel":
 *   sample-import/products-import-OK.xlsx      every row is valid
 *   sample-import/products-import-ERRORS.xlsx  good rows mixed with one example of each mistake
 *   npx tsx scripts/make-sample-imports.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { buildTemplate } from '../src/main/services/importTemplate'

const CATS = ['Shirts', 'T-Shirts', 'Trousers', 'Jeans', 'Belts', 'Wallets', 'Watches', 'Goggles']
const cats = CATS.map((name) => ({ name, hsn: '', gst: '' }))
type R = (string | number)[]
// old row layout the template builder takes: Product, Internal, Brand, Category, Size, Colour, MRP, Sale, Cost, Qty
const row = (cat: string, item: string, size: string, pcs: number | string, cost: number | string, sell: number | string): R => ['' + item, '', '', cat, size, '', sell, '', cost, pcs]

const ok: R[] = [
  ...['38', '40', '42', '44'].map((s, i) => row('Shirts', 'Oxford Formal Shirt', s, 6 + i, 780, 1499)),
  ...['M', 'L', 'XL'].map((s, i) => row('Shirts', 'Linen Casual Shirt', s, 4 + i, 1500, 2499)),
  ...['M', 'L', 'XL'].map((s, i) => row('T-Shirts', 'Classic Polo T-Shirt', s, 8 - i, 420, 899)),
  ...['S', 'M', 'L', 'XL'].map((s, i) => row('T-Shirts', 'Round Neck T-Shirt', s, 5 + i, 260, 549)),
  ...['30', '32', '34', '36'].map((s, i) => row('Trousers', 'Chino Trouser', s, 3 + i, 950, 1799)),
  ...['30', '32', '34', '36'].map((s, i) => row('Jeans', 'Slim Fit Jeans', s, 4 + i, 1150, 2199)),
  ...['32', '34', '36', '38'].map((s, i) => row('Belts', 'Leather Belt', s, 5 + i, 350, 799)),
  row('Wallets', 'Leather Wallet', 'Free', 12, 300, 699),
  row('Watches', 'Analog Watch', 'Free', 6, 1400, 2499),
  row('Goggles', 'Aviator Sunglasses', 'Free', 9, 520, 1199)
]

const bad: R[] = [
  row('Shirts', 'Test Good Shirt', 'M', 5, 400, 999), // OK
  row('Shirts', 'Test Good Shirt', 'L', 5, 400, 999), // OK
  row('Shirts', '', 'M', 3, 400, 999), // Item name missing
  row('Shirts', 'Test No Size', '', 3, 400, 999), // Size missing
  row('', 'Test No Category', 'M', 3, 400, 999), // Category missing
  row('Hoodies', 'Test Unknown Category', 'M', 3, 400, 999), // Unknown category
  row('T-Shirts', 'Test Zero Price', 'M', 3, 400, 0), // Sales price must be above 0
  row('T-Shirts', 'Test Text Price', 'M', 3, 400, 'abc'), // Sales price not a number
  row('T-Shirts', 'Test Bad Cost', 'M', 3, 'xyz', 599), // Purchase price not a number
  row('T-Shirts', 'Test Half Pieces', 'M', 2.5, 300, 599), // Pieces must be a whole number
  row('T-Shirts', 'Test Negative Pieces', 'M', -4, 300, 599), // Pieces must be a whole number
  row('Jeans', 'Test Twice', '32', 2, 900, 1999), // OK
  row('Jeans', 'Test Twice', '32', 2, 900, 1999), // Same size appears twice
  row('Belts', 'Test Mixed Category', '34', 2, 300, 699), // OK
  row('Wallets', 'Test Mixed Category', '36', 2, 300, 699), // Different category from first row
  row('Shirts', 'Oxford Formal Shirt', '40', 2, 780, 1499), // Already exists once products-import-OK.xlsx is imported
  row('Watches', 'Test Good Watch', 'Free', 4, 1000, 1999) // OK
]

async function main(): Promise<void> {
  mkdirSync('sample-import', { recursive: true })
  writeFileSync('sample-import/products-import-OK.xlsx', await buildTemplate(cats, ok))
  writeFileSync('sample-import/products-import-ERRORS.xlsx', await buildTemplate(cats, bad))
  console.log(`OK file: ${ok.length} rows · ERRORS file: ${bad.length} rows`)
}
main().catch((e: unknown) => { console.error(e); process.exit(1) })
