/*
 * HSN code guessed from a category name, so the box fills in by itself while a new category is typed. It is only a
 * starting point: the shop can type over it, and the Categories screen already tells them to get their CA to confirm it.
 * This covers common clothing and accessory words directly (not only the few "type of item" pictures), so a category
 * like "Skirts" or "Tops" gets a guess too, not just the ones that also have a drawn picture.
 */
const RULES: [RegExp, string][] = [
  [/t-?shirt|tee\b|polo/, '6109'],
  [/shirt/, '6205'],
  [/blouse|\btops?\b/, '6206'],
  [/skirt/, '6204'],
  [/\bdress(es)?\b|frock|gown/, '6204'],
  [/jean|denim/, '6203'],
  [/trouser|\bpants?\b|chino|legging/, '6203'],
  [/short/, '6203'],
  [/kurta|kurti|ethnic/, '6211'],
  [/sari|saree|lehenga|lehnga/, '6211'],
  [/sweater|hoodie|sweatshirt|pullover/, '6110'],
  [/jacket|coat|blazer/, '6201'],
  [/night|innerwear|underwear|lingerie|\bvests?\b/, '6108'],
  [/sock/, '6115'],
  [/\bcaps?\b|\bhats?\b/, '6505'],
  [/scarv|scarf|stole|shawl/, '6214'],
  [/glove/, '6116'],
  [/sport|active|tracksuit|\bgym/, '6112'],
  [/shoe|footwear|sandal|slipper|sneaker/, '6403'],
  [/belt/, '4203'],
  [/wallet|purse|\bbags?\b/, '4202'],
  [/watch/, '9102'],
  [/goggle|sunglass|eyewear/, '9004']
]

/** Best guess of the HSN code from a category name ("T-Shirts" → 6109, "Skirts" → 6204); '' when nothing matches. */
export function hsnFor(name: string): string {
  const n = name.toLowerCase()
  return RULES.find(([re]) => re.test(n))?.[1] ?? ''
}
