import { useId, type CSSProperties } from 'react'
import { useAppearance } from '../appearance'

/*
 * Charts of the MARS POS design, drawn as SVG from real report data. They are coloured only through the theme tokens
 * (--accent, --accent-tint, --bar1, --b2fill), so they follow the chosen look and accent.
 */
export interface Point { label: string; value: number; /** optional second layer (discounts); drawn only when given */ extra?: number }

const W = 560
const H = 230
const gridYs = [0, 1, 2, 3].map((i) => 14 + (i * (H - 40)) / 3)
const Label = ({ x, text }: { x: number; text: string }) => <text x={x} y={H - 6} textAnchor="middle" fontSize="11.5" fill="var(--muted)" fontFamily="var(--font)">{text}</text>

/** Main chart: stacked bars (with a hatched second layer) in Minimal Pills, an area line in Deep Blue Pro. */
export function TrendChart({ points, kind }: { points: Point[]; kind?: 'bars' | 'line' }) {
  const { look } = useAppearance()
  if (!points.length) return <div className="empty">No sales in this period</div>
  // a line needs two days at least: one day shows as a bar
  const k = points.length < 2 ? 'bars' : kind ?? (look === 'pill' ? 'bars' : 'line')
  return <div className="chart">{k === 'bars' ? <Bars points={points} /> : <AreaLine points={points} />}</div>
}

export function Bars({ points }: { points: Point[] }) {
  const hx = useId().replace(/:/g, '')
  const n = points.length
  const max = Math.max(...points.map((p) => p.value + (p.extra ?? 0)), 1) * 1.12
  const slot = (W - 40) / n
  const bw = Math.min(36, slot * 0.62)
  const r = Math.min(8, bw / 3)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sales chart">
      <defs>
        <pattern id={hx} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect className="hx1" width="6" height="6" /><rect className="hx2" width="3" height="6" />
        </pattern>
      </defs>
      {gridYs.map((y) => <line key={y} x1="12" x2={W - 8} y1={y} y2={y} stroke="var(--line)" />)}
      {points.map((p, i) => {
        const x = 24 + i * slot + (slot - bw) / 2
        const ha = (p.value / max) * (H - 48)
        const hb = ((p.extra ?? 0) / max) * (H - 48)
        const ya = H - 26 - ha
        return (
          <g key={i}>
            <rect className="bb b1" style={{ '--i': i } as CSSProperties} x={x} y={ya} width={bw} height={Math.max(ha, 0)} rx={r}><title>{p.label}</title></rect>
            {hb > 2 && <rect className="bb" style={{ '--i': i } as CSSProperties} fill={`url(#${hx})`} x={x} y={ya - hb - 3} width={bw} height={hb} rx={r} data-layer="2" />}
            <Label x={x + bw / 2} text={p.label} />
          </g>
        )
      })}
    </svg>
  )
}

function AreaLine({ points }: { points: Point[] }) {
  const ga = useId().replace(/:/g, '')
  const n = points.length
  const max = Math.max(...points.map((p) => p.value), 1) * 1.15
  const pts = points.map((p, i) => [n === 1 ? W / 2 : 24 + (i * (W - 48)) / (n - 1), H - 26 - (p.value / max) * (H - 44)] as const)
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sales chart">
      <defs>
        <linearGradient id={ga} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity=".30" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {gridYs.map((y) => <line key={y} x1="12" x2={W - 8} y1={y} y2={y} stroke="var(--line)" strokeDasharray="3 4" />)}
      <path className="area" d={`${d} L${pts[n - 1]![0]} ${H - 26} L${pts[0]![0]} ${H - 26}Z`} fill={`url(#${ga})`} />
      <path className="ln" pathLength={1} d={d} />
      {pts.map((p, i) => <circle key={i} className="dotc" style={{ '--i': i } as CSSProperties} cx={p[0]} cy={p[1]} r="5"><title>{points[i]!.label}</title></circle>)}
      {points.map((p, i) => <Label key={i} x={pts[i]![0]} text={p.label} />)}
    </svg>
  )
}

const DONUT = ['var(--donut-1)', 'var(--donut-2)', 'var(--donut-3)', 'var(--donut-4)']

/** Donut with up to 4 parts (shares in %) and its legend. */
export function Donut({ parts, centre, sub }: { parts: { label: string; pct: number }[]; centre: string; sub: string }) {
  const R = 38
  const C = 2 * Math.PI * R // dashes in real length: pathLength is not applied to dashes on a circle everywhere
  let offset = 0
  const shown = parts.slice(0, 4)
  return (
    <div className="dn">
      <svg viewBox="0 0 100 100" role="img" aria-label={sub}>
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--soft)" strokeWidth="14" />
        {shown.map((p, i) => {
          const el = <circle key={i} className="seg" style={{ '--i': i, stroke: DONUT[i] } as CSSProperties} cx="50" cy="50" r={R} strokeDasharray={`${(p.pct / 100) * C} ${C}`} strokeDashoffset={(-offset / 100) * C} transform="rotate(-90 50 50)" />
          offset += p.pct
          return el
        })}
        <text x="50" y="49" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="var(--text)" fontFamily="var(--font)">{centre}</text>
        <text x="50" y="60" textAnchor="middle" fontSize="7" fill="var(--muted)" fontFamily="var(--font)">{sub}</text>
      </svg>
      <div className="lg">{shown.map((p, i) => <div key={i}><i style={{ background: DONUT[i] }} />{p.label} {p.pct}%</div>)}</div>
    </div>
  )
}

const MIX = ['var(--accent)', 'var(--bar1)', 'var(--accent-tint)', 'var(--muted)']

/** One bar split into shares (payment mix), with its legend. */
export function StackBar({ parts }: { parts: { label: string; pct: number }[] }) {
  const shown = parts.slice(0, 4)
  return (
    <>
      <div className="stack">{shown.map((p, i) => <i key={i} style={{ width: `${p.pct}%`, background: MIX[i], animationDelay: `${i * 0.1}s` }} />)}</div>
      <div className="lg">{shown.map((p, i) => <div key={i}><i style={{ background: MIX[i] }} />{p.label} {p.pct}%</div>)}</div>
    </>
  )
}

/** Whole-number shares that add up to 100. */
export function shares<T>(items: T[], value: (t: T) => number): number[] {
  const total = items.reduce((a, t) => a + Math.max(0, value(t)), 0)
  if (!total) return items.map(() => 0)
  const raw = items.map((t) => (Math.max(0, value(t)) / total) * 100)
  const out = raw.map(Math.floor)
  let left = 100 - out.reduce((a, b) => a + b, 0)
  raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { out[i]!++; left-- } })
  return out
}
