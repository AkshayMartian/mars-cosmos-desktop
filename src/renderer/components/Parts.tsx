import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { motionOff } from '../appearance'
import { Garment } from './Garment'
import { Icon } from './Icon'

export const initials = (name: string): string => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'

/** On/off switch (design: round knob that springs across). */
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean, e: React.MouseEvent) => void; label: string }) {
  return <button type="button" className="tog" role="switch" aria-checked={on} aria-label={label} onClick={(e) => onChange(!on, e)} />
}

/** A number that counts up when it first shows or changes (instant when motion is off). */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(() => (motionOff() ? value : 0))
  const from = useRef(0)
  useEffect(() => {
    if (motionOff()) { setShown(value); from.current = value; return }
    const start = performance.now()
    const a = from.current
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 900)
      setShown(Math.round(a + (value - a) * (1 - Math.pow(1 - k, 3))))
      if (k < 1) raf = requestAnimationFrame(tick)
      else from.current = value
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{format(shown)}</>
}

/** KPI tile: label, big number (counts up) and an optional note. The first tile of a row is the coloured hero tile. */
export function Kpi({ label, value, format, note, tone }: { label: string; value: number; format: (n: number) => string; note?: ReactNode; tone?: 'bad' }) {
  return (
    <div className="kpi lift">
      <small>{label}</small>
      <div className="v"><CountUp value={value} format={format} /></div>
      {note && <div className={`d${tone ? ' ' + tone : ''}`}>{note}</div>}
    </div>
  )
}

/** Thin bar that grows to `pct` (0–100). `i` staggers several bars. */
export function Progress({ pct, i = 0, muted }: { pct: number; i?: number; muted?: boolean }) {
  return <div className="bar2"><i style={{ width: `${Math.max(0, Math.min(100, pct))}%`, '--i': i, ...(muted ? { background: 'var(--muted)' } : {}) } as CSSProperties} /></div>
}

/** Round initials badge. */
export function Avatar({ name, size }: { name: string; size?: number }) {
  return <span className="av" style={size ? { width: size, height: size, fontSize: Math.round(size / 3) } : undefined}>{initials(name)}</span>
}

/** Product picture (or a neutral garment icon when there is no photo). */
export function Thumb({ src, size = 44, kind, colour }: { src?: string | null; size?: number; kind?: string | null; colour?: string }) {
  return <div className="th" style={size !== 44 ? { width: size, height: size } : undefined}>{src ? <img src={src} alt="" /> : kind ? <Garment kind={kind} colour={colour} size={Math.round(size * 0.8)} /> : <Icon name="shirt" size={Math.round(size * 0.5)} />}</div>
}

/** Grey placeholder blocks while a screen loads. */
export function Skeleton() {
  return (
    <div className="skel">
      <div className="sk" style={{ height: 46, width: 320 }} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12 }}>{[0, 1, 2, 3].map((i) => <div key={i} className="sk" style={{ height: 104 }} />)}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr', gap: 12 }}>{[0, 1, 2].map((i) => <div key={i} className="sk" style={{ height: 300 }} />)}</div>
    </div>
  )
}

/** Segmented pill buttons (one choice). */
export function Pills<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="pills" role="group" aria-label={label}>
      {options.map(([k, l]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  )
}
