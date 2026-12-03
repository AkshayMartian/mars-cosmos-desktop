/*
 * The picture shown for an item that has no photo yet: one drawn garment per "type of item". Every category has one
 * (chosen when the category is added; the app guesses it from the name until then).
 */
export const GARMENTS = [
  { key: 'shirt', label: 'Shirt' }, { key: 'tee', label: 'T-Shirt' }, { key: 'jeans', label: 'Jeans' }, { key: 'trouser', label: 'Trouser' },
  { key: 'shorts', label: 'Shorts' }, { key: 'kurta', label: 'Kurta' }, { key: 'jacket', label: 'Jacket' }, { key: 'shoe', label: 'Shoes' },
  { key: 'belt', label: 'Belt' }, { key: 'wallet', label: 'Wallet' }, { key: 'watch', label: 'Watch' }, { key: 'goggles', label: 'Goggles' },
  { key: 'other', label: 'Other' }
] as const

export type GarmentKey = (typeof GARMENTS)[number]['key']
export const isGarment = (k: string): k is GarmentKey => GARMENTS.some((g) => g.key === k)

/** Best guess of the picture from a category name ("T-Shirts" → tee, "Formal Trousers" → trouser). */
export function garmentFor(name: string): GarmentKey {
  const n = name.toLowerCase()
  if (/t-?shirt|tee\b|polo/.test(n)) return 'tee'
  if (/shirt/.test(n)) return 'shirt'
  if (/jean|denim/.test(n)) return 'jeans'
  if (/trouser|pant|chino/.test(n)) return 'trouser'
  if (/short/.test(n)) return 'shorts'
  if (/kurta|ethnic|kurti/.test(n)) return 'kurta'
  if (/jacket|coat|blazer|sweater|hoodie/.test(n)) return 'jacket'
  if (/shoe|footwear|sandal|slipper|sneaker/.test(n)) return 'shoe'
  if (/belt/.test(n)) return 'belt'
  if (/wallet|purse/.test(n)) return 'wallet'
  if (/watch/.test(n)) return 'watch'
  if (/goggle|sunglass|glass|eyewear/.test(n)) return 'goggles'
  return 'other'
}

/** The stored choice, or the guess from the name when none was chosen. */
export const garmentOf = (icon: string | null | undefined, name: string): GarmentKey => (icon && isGarment(icon) ? icon : garmentFor(name))
