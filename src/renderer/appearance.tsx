import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'

/*
 * Appearance of the app (MARS POS Shop Owner design), saved on this PC:
 *   look     "pill" (Minimal Pills, default) | "blue" (Deep Blue Pro)  → <html data-theme>, localStorage "mars_theme"
 *   accent   one of 9 colours, or none picked yet (then it follows the look) → CSS variables on <html>, "mars_accent"
 *   glass    the optional Liquid Glass layer                              → <html data-glass="on|off">, "mars_glass"
 *   reduce   Reduce animations                                            → .noanim on <html>, "mars_reduce_motion"
 *   hl       Selected menu colour in Minimal Pills: "accent" (default) | "black" → <html data-hl>, "mars_hl"
 * Changes use a circular wipe from the click point (document.startViewTransition), or apply at once when motion is off.
 */
export type Look = 'pill' | 'blue'
export const LOOKS: Look[] = ['pill', 'blue']
export const LOOK_LABEL: Record<Look, string> = { pill: 'Minimal Pills', blue: 'Deep Blue Pro' }
export const NEXT_LOOK: Record<Look, Look> = { pill: 'blue', blue: 'pill' }

export const ACCENTS = [
  ['orange', 'Orange', '#EE5A2B'], ['blue', 'Blue', '#4968E6'], ['emerald', 'Emerald', '#16A06B'],
  ['violet', 'Violet', '#7C4DE0'], ['rose', 'Rose', '#E4457A'], ['teal', 'Teal', '#0E93A0'],
  ['rust', 'MARS Rust', '#B4441F'], ['gold', 'Gold', '#C98A0B'], ['slate', 'Slate', '#475569']
] as const
export type AccentId = (typeof ACCENTS)[number][0]
/** The accent each look uses until the person picks one. */
export const LOOK_ACCENT: Record<Look, AccentId> = { pill: 'orange', blue: 'blue' }

/** Colour of the selected menu icon, tab, rows and main buttons in Minimal Pills. */
export type Highlight = 'accent' | 'black'
export interface Appearance { look: Look; accent: AccentId; accentPicked: boolean; glass: boolean; reduce: boolean; hl: Highlight }

const K = { look: 'mars_theme', accent: 'mars_accent', glass: 'mars_glass', reduce: 'mars_reduce_motion', hl: 'mars_hl' } as const
const read = (k: string): string | null => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string): void => { try { localStorage.setItem(k, v) } catch { /* private mode: not remembered */ } }

export const isLook = (v: unknown): v is Look => v === 'pill' || v === 'blue'
export const isAccent = (v: unknown): v is AccentId => ACCENTS.some((a) => a[0] === v)

/** Lightens (p > 0, towards white) or darkens (p < 0, towards black) a #rrggbb colour by the fraction |p|. */
export function shade(hex: string, p: number): string {
  const n = parseInt(hex.slice(1), 16)
  const f = p < 0 ? 0 : 255
  const t = Math.abs(p)
  const mix = (c: number) => Math.round((f - c) * t + c)
  const r = mix(n >> 16), g = mix((n >> 8) & 255), b = mix(n & 255)
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)
}

/** The accent family generated from one colour (all of it is set as CSS variables). */
export function accentVars(hex: string): Record<string, string> {
  const n = parseInt(hex.slice(1), 16)
  const rgb = `${n >> 16},${(n >> 8) & 255},${n & 255}`
  return {
    '--accent': hex,
    '--accent-soft': shade(hex, 0.86),
    '--accent-tint': shade(hex, 0.62),
    '--hero': `linear-gradient(150deg,${shade(hex, 0.1)},${hex} 55%,${shade(hex, -0.12)})`,
    '--hero-sh': `0 10px 24px rgba(${rgb},.28)`,
    '--hero-sh-c': `rgba(${rgb},.32)`,
    // Liquid Glass wallpaper and its two drifting blobs, tinted by the accent
    '--g0': shade(hex, 0.95), '--g1': shade(hex, 0.84), '--g2': shade(hex, 0.9), '--g3': shade(hex, 0.87),
    '--gb1': shade(hex, 0.7), '--gb2': shade(hex, 0.8)
  }
}

function load(): Appearance {
  const look = isLook(read(K.look)) ? (read(K.look) as Look) : 'pill'
  const saved = read(K.accent)
  return { look, accent: isAccent(saved) ? saved : LOOK_ACCENT[look], accentPicked: isAccent(saved), glass: read(K.glass) === '1', reduce: read(K.reduce) === '1', hl: read(K.hl) === 'black' ? 'black' : 'accent' }
}

let state: Appearance = load()
const subs = new Set<() => void>()

/** Puts the state on <html>: data-theme, data-glass, .noanim and the accent variables. */
export function paint(s: Appearance = state): void {
  const html = document.documentElement
  html.dataset.theme = s.look
  html.dataset.glass = s.glass ? 'on' : 'off'
  html.classList.toggle('noanim', s.reduce)
  html.dataset.hl = s.hl
  const hex = ACCENTS.find((a) => a[0] === s.accent)![2]
  for (const [k, v] of Object.entries(accentVars(hex))) html.style.setProperty(k, v)
}

/** Motion is off with Reduce animations, or when Windows asks for reduced motion. */
export const motionOff = (): boolean => state.reduce || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

export function wipeRadius(x: number, y: number, w: number, h: number): number {
  return Math.hypot(Math.max(x, w - x), Math.max(y, h - y))
}

/** Applies a change; with motion, the new look grows as a circle from the click point. */
function change(next: Appearance, at?: { clientX: number; clientY: number }, toast?: string, still = false): void {
  const apply = () => { state = next; paint(next); subs.forEach((f) => f()) }
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } }
  if (!doc.startViewTransition || motionOff() || still) apply()
  else {
    const x = at?.clientX ?? innerWidth / 2
    const y = at?.clientY ?? innerHeight / 2
    const r = wipeRadius(x, y, innerWidth, innerHeight)
    doc.startViewTransition(apply).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 650, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' }
      )
    }).catch(() => undefined)
  }
  if (toast) window.dispatchEvent(new CustomEvent('mars:toast', { detail: toast }))
}

type At = { clientX: number; clientY: number }
export const appearance = {
  get: (): Appearance => state,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f) } },
  setLook(look: Look, at?: At) {
    if (look === state.look) return
    write(K.look, look)
    // an accent never picked follows the look (orange for Pills, blue for Blue)
    change({ ...state, look, accent: state.accentPicked ? state.accent : LOOK_ACCENT[look] }, at, `${LOOK_LABEL[look]} look applied`)
  },
  setAccent(accent: AccentId, at?: At) {
    if (accent === state.accent && state.accentPicked) return
    write(K.accent, accent)
    change({ ...state, accent, accentPicked: true }, at)
  },
  setGlass(glass: boolean, at?: At) {
    write(K.glass, glass ? '1' : '0')
    // no circle wipe here: it would photograph the whole window twice with every blur layer on, which froze the app
    change({ ...state, glass }, at, `Liquid Glass ${glass ? 'on' : 'off'}`, true)
  },
  setHighlight(hl: Highlight, at?: At) {
    if (hl === state.hl) return
    write(K.hl, hl)
    change({ ...state, hl }, at)
  },
  setReduce(reduce: boolean) {
    write(K.reduce, reduce ? '1' : '0')
    state = { ...state, reduce }
    paint(state)
    subs.forEach((f) => f())
  }
}

const Ctx = createContext<Appearance | null>(null)

/** Gives every component the current appearance (re-renders on every change). */
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const value = useSyncExternalStore(appearance.subscribe, appearance.get)
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useAppearance(): Appearance & typeof appearance {
  const v = useContext(Ctx) ?? appearance.get()
  return { ...appearance, ...v }
}
