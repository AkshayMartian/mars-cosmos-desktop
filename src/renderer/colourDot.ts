/**
 * The colour to paint for a colour name typed on a product ("Navy", "Sky", "Off white"…), for the small colour dots.
 * A shade the shop picked for the name comes first, then common shop names, then any colour name the browser knows; anything else gets a neutral grey (the name is still
 * shown as the dot's tooltip).
 */
const NAMED: Record<string, string> = {
  black: '#1C1C22', white: '#F1EFEA', 'off white': '#EFEBDF', offwhite: '#EFEBDF', cream: '#EDE6D6', ivory: '#F3EEDC',
  grey: '#8A8F98', gray: '#8A8F98', 'light grey': '#C3C6CC', 'dark grey': '#4A4E56', charcoal: '#36393F', silver: '#BFC3C9',
  navy: '#25356B', 'navy blue': '#25356B', blue: '#3A63B8', 'royal blue': '#2F4FB5', sky: '#8FB8DE', 'sky blue': '#8FB8DE',
  'light blue': '#A9C8E8', denim: '#4A6C97', indigo: '#2F4F7F', teal: '#2F7F7A', turquoise: '#3FB6B0',
  green: '#3E8E5E', olive: '#8A8F4F', 'olive green': '#7A7F45', 'bottle green': '#2F5F54', mint: '#A8D8C0', 'dark green': '#2F5F44',
  yellow: '#D9A93F', mustard: '#C9A13A', gold: '#C98A0B', orange: '#E8833A', peach: '#F2B79B', coral: '#EE7A5F',
  red: '#C0343A', maroon: '#9B2F3F', wine: '#722F37', burgundy: '#7A2639', rust: '#B4441F', pink: '#E58FB0', 'baby pink': '#F4C2CF',
  magenta: '#C2387F', purple: '#6E4A9E', lavender: '#B9A7DA', violet: '#7C4DE0',
  brown: '#7A5337', tan: '#C49A6C', khaki: '#C3B091', beige: '#D9C7A3', camel: '#B88A57', coffee: '#5B3D2B', chocolate: '#4E3426',
  multi: 'conic-gradient(#f44,#fc4,#4d6,#4cf,#74f,#f4a,#f44)', multicolour: 'conic-gradient(#f44,#fc4,#4d6,#4cf,#74f,#f4a,#f44)'
}

const cache = new Map<string, string>()

/** The shades the shop chose for its own colour names; they come before the ready ones. */
let shades: Record<string, string> = {}
const keyOf = (name: string): string => name.trim().toLowerCase().replace(/\s+/g, ' ')
export function setShades(chosen: Record<string, string>): void {
  shades = Object.fromEntries(Object.entries(chosen).map(([k, v]) => [keyOf(k), v]))
  cache.clear()
}

/** The colour name with its code ("Blue #3A63B8"). A name that already has its code is left alone; "Multi" has no single code. */
export function colourLabel(name: string): string {
  if (/#[0-9a-f]{6}$/i.test(name.trim())) return name
  const c = colourOf(name)
  return /^#[0-9a-f]{6}$/i.test(c) ? `${name} ${c.toUpperCase()}` : name
}

export function colourOf(name: string): string {
  const key = name.trim().toLowerCase()
  const hit = cache.get(key)
  if (hit) return hit
  let c = shades[keyOf(name)] ?? NAMED[key] ?? NAMED[keyOf(name)]
  if (!c) {
    const plain = key.replace(/\s+/g, '')
    c = typeof CSS !== 'undefined' && CSS.supports?.('color', plain) ? plain : '#B5B8BF'
  }
  cache.set(key, c)
  return c
}
