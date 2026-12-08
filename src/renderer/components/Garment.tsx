import { GARMENTS, isGarment, type GarmentKey } from '@shared/garments'
import { colourOf } from '../colourDot'

/** A drawn garment (flat, in colour) for items without a photo. The shapes are fixed strings from this file, never user text. */
function shade(hex: string, p: number): string {
  const n = parseInt(hex.slice(1), 16)
  let r = n >> 16, g = (n >> 8) & 255, b = n & 255
  const f = p < 0 ? 0 : 255, t = Math.abs(p)
  r = Math.round((f - r) * t + r); g = Math.round((f - g) * t + g); b = Math.round((f - b) * t + b)
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)
}

function shapes(kind: string, c: string): string {
  const d = shade(c, -0.18), l = shade(c, 0.22), s = `stroke="${d}" stroke-width="1.2" stroke-linejoin="round"`
  switch (kind) {
    case 'tee':
      return `<path d="M30 18 L42 13 Q50 23 58 13 L70 18 L91 33 L81 47 L71 41 L71 88 L29 88 L29 41 L19 47 L9 33Z" fill="${c}" ${s}/><path d="M42 13 Q50 23 58 13" fill="none" stroke="${d}" stroke-width="3"/><path d="M60 20 L71 41 L71 88 L62 88Z" fill="#000" opacity=".07"/>`
    case 'shirt':
      return `<path d="M32 15 L44 11 L50 19 L56 11 L68 15 L93 36 L85 72 L75 70 L72 46 L71 91 L29 91 L28 46 L25 70 L15 72 L7 36Z" fill="${c}" ${s}/><path d="M44 11 L50 19 L40 24Z M56 11 L50 19 L60 24Z" fill="${l}" ${s}/><path d="M50 19 L50 91" stroke="${d}" stroke-width="1.2"/>${[30, 42, 54, 66, 78].map((y) => `<circle cx="50" cy="${y}" r="1.4" fill="${d}"/>`).join('')}<rect x="56" y="38" width="10" height="11" rx="1.5" fill="none" stroke="${d}" stroke-width="1"/><path d="M60 14 L72 46 L71 91 L62 91Z" fill="#000" opacity=".07"/>`
    case 'jacket':
      return `<path d="M30 14 L42 10 L50 18 L58 10 L70 14 L94 36 L86 74 L75 72 L73 46 L72 90 L28 90 L27 46 L25 72 L14 74 L6 36Z" fill="${c}" ${s}/><path d="M42 10 L50 18 L38 26Z M58 10 L50 18 L62 26Z" fill="${l}" ${s}/><path d="M50 18 L50 90" stroke="${d}" stroke-width="1.4"/><rect x="33" y="56" width="13" height="14" rx="2" fill="none" ${s}/><rect x="54" y="56" width="13" height="14" rx="2" fill="none" ${s}/><path d="M62 12 L73 46 L72 90 L62 90Z" fill="#000" opacity=".08"/>`
    case 'jeans':
    case 'trouser':
      return `<path d="M29 9 L71 9 L75 92 L54 92 L50 38 L46 92 L25 92Z" fill="${c}" ${s}/><rect x="29" y="9" width="42" height="7" fill="${d}" opacity=".55"/><path d="M50 16 L50 38" stroke="${d}" stroke-width="1.2"/><path d="M33 17 Q41 24 44 30 M67 17 Q59 24 56 30" fill="none" stroke="${l}" stroke-width="1.2" stroke-dasharray="2 1.6"/><path d="M60 9 L71 9 L75 92 L54 92Z" fill="#000" opacity=".07"/>`
    case 'shorts':
      return `<path d="M27 18 L73 18 L80 66 L55 66 L50 42 L45 66 L20 66Z" fill="${c}" ${s}/><rect x="27" y="18" width="46" height="7" fill="${d}" opacity=".5"/><path d="M50 25 L50 42" stroke="${d}" stroke-width="1.2"/><rect x="29" y="40" width="12" height="13" rx="2" fill="none" ${s}/><rect x="59" y="40" width="12" height="13" rx="2" fill="none" ${s}/><path d="M62 18 L73 18 L80 66 L55 66Z" fill="#000" opacity=".07"/>`
    case 'kurta':
      return `<path d="M34 11 L44 9 Q50 19 56 9 L66 11 L90 30 L82 46 L72 40 L74 94 L26 94 L28 40 L18 46 L10 30Z" fill="${c}" ${s}/><path d="M44 9 Q50 19 56 9 M50 19 L50 50" fill="none" stroke="${l}" stroke-width="2"/>${[26, 34, 42].map((y) => `<circle cx="50" cy="${y}" r="1.4" fill="${l}"/>`).join('')}<path d="M62 10 L74 94 L26 94Z" fill="#000" opacity=".06"/>`
    case 'shoe':
      return `<path d="M10 60 Q10 46 26 44 L42 56 L62 54 Q86 56 91 68 L91 74 L10 74Z" fill="${c}" ${s}/><rect x="10" y="72" width="81" height="7" rx="3.5" fill="#F7F4EE" stroke="#cfc8be"/><path d="M28 47 L38 58 M33 46 L43 56 M38 48 L47 56" stroke="${l}" stroke-width="1.3"/>`
    case 'belt':
      return `<rect x="6" y="42" width="88" height="15" rx="3" fill="${c}" ${s}/><rect x="40" y="37" width="20" height="25" rx="3" fill="none" stroke="${d}" stroke-width="3"/><rect x="48" y="45" width="10" height="9" rx="1.5" fill="${d}" opacity=".5"/>${[68, 76, 84].map((x) => `<circle cx="${x}" cy="49.500" r="1.800" fill="${d}"/>`).join('')}`
    case 'wallet':
      return `<rect x="12" y="26" width="76" height="52" rx="7" fill="${c}" ${s}/><path d="M12 40 H88" stroke="${d}" stroke-width="1.2"/><rect x="62" y="48" width="26" height="16" rx="5" fill="${l}" ${s}/><circle cx="71" cy="56" r="2.4" fill="${d}"/>`
    case 'watch':
      return `<rect x="38" y="6" width="24" height="26" rx="4" fill="${c}" ${s}/><rect x="38" y="68" width="24" height="26" rx="4" fill="${c}" ${s}/><circle cx="50" cy="50" r="22" fill="${l}" ${s}/><circle cx="50" cy="50" r="17" fill="#fff" opacity=".8"/><path d="M50 50 V37 M50 50 L59 55" stroke="${d}" stroke-width="2.2" stroke-linecap="round"/>`
    case 'goggles':
      return `<circle cx="30" cy="52" r="17" fill="${c}" ${s}/><circle cx="70" cy="52" r="17" fill="${c}" ${s}/><circle cx="30" cy="52" r="12" fill="${l}" opacity=".6"/><circle cx="70" cy="52" r="12" fill="${l}" opacity=".6"/><path d="M47 50 Q50 45 53 50 M13 46 L5 38 M87 46 L95 38" fill="none" stroke="${d}" stroke-width="3" stroke-linecap="round"/>`
    default:
      return `<path d="M50 20 Q50 12 57 12 Q64 12 64 19 Q64 25 56 28 L50 33 L8 66 Q5 70 9 72 L91 72 Q95 70 92 66 L56 38" fill="none" stroke="${d}" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 72 L50 36 L88 72Z" fill="${c}" opacity=".5"/>`
  }
}

/** The colour of each type of item when the item's own colour is not known. */
const DEFAULTS: Record<GarmentKey, string> = {
  shirt: '#4C7BD9', tee: '#F26B3A', jeans: '#3F6EA8', trouser: '#C49A6C', shorts: '#2FA58E', kurta: '#D9485F',
  jacket: '#3E8E5E', shoe: '#E0503F', belt: '#9A5B34', wallet: '#B5703F', watch: '#4A58B8', goggles: '#7C4DE0', other: '#2F9FB0'
}
const UNKNOWN = colourOf('')

/** The picture of one type of item; `colour` is the item's colour name ("Navy"), if it has one. */
export function Garment({ kind, size = 64, colour }: { kind?: string | null; size?: number; colour?: string }) {
  const k = kind && isGarment(kind) ? kind : 'other'
  const own = colour ? colourOf(colour) : ''
  // the shading needs a #rrggbb value, so a name with no known one (or "multi") gets the type's colour
  const fill = /^#[0-9a-f]{6}$/i.test(own) && own !== UNKNOWN ? own : DEFAULTS[k]
  return <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={GARMENTS.find((g) => g.key === k)?.label} dangerouslySetInnerHTML={{ __html: shapes(k, fill) }} />
}
