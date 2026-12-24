/*
 * The app has one fixed appearance: the Deep Blue Pro look with the orange accent. Nothing is chosen or saved per PC.
 *   look    → <html data-theme="blue">
 *   accent  → CSS variables on <html>
 */
export type Look = 'pill' | 'blue'
export interface Appearance { look: Look; glass: boolean }

export const APPEARANCE: Appearance = { look: 'blue', glass: false }
export const ACCENT = '#B4441F'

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
    '--hero-sh-c': `rgba(${rgb},.32)`
  }
}

/** Puts the look and the accent variables on <html>. */
export function paint(): void {
  const html = document.documentElement
  html.dataset.theme = APPEARANCE.look
  html.dataset.glass = APPEARANCE.glass ? 'on' : 'off'
  for (const [k, v] of Object.entries(accentVars(ACCENT))) html.style.setProperty(k, v)
}

/** Motion is off when Windows asks for reduced motion. */
export const motionOff = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

export const useAppearance = (): Appearance => APPEARANCE
