import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAppearance } from '../appearance'
import { Pills } from './Parts'

/** Where a screen's own options go in the top bar (Minimal Pills): the Shell renders this element. */
export const BAR_SLOT = 'bar-sub'

/**
 * A screen's options (period, filter, settings tab). In Minimal Pills they show as the pill tabs of the top bar, with the
 * sliding indicator; in Deep Blue Pro they stay in the page as small pills (or nothing, with `pillOnly`).
 */
export function TopTabs<T extends string>({ label, value, options, onChange, pillOnly }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; pillOnly?: boolean
}) {
  const { look } = useAppearance()
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => { setSlot(document.getElementById(BAR_SLOT)) }, [look])
  if (look === 'pill' && slot) return createPortal(<BarTabs label={label} value={value} options={options} onChange={onChange} />, slot)
  return pillOnly ? null : <Pills label={label} value={value} options={options} onChange={onChange} />
}

function BarTabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<{ left: number; width: number } | null>(null)
  const measure = useCallback(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-current="page"]')
    setBox(el ? { left: el.offsetLeft, width: el.offsetWidth } : null)
  }, [])
  useLayoutEffect(() => { measure() }, [measure, value, options])
  // the chosen tab stays in view when there are more tabs than room (Settings)
  useEffect(() => { ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [value])
  useEffect(() => {
    window.addEventListener('resize', measure)
    void document.fonts?.ready.then(measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure])
  return (
    <div className="ptabs" ref={ref} role="group" aria-label={label} onWheel={(e) => { if (e.deltaY && !e.deltaX) e.currentTarget.scrollLeft += e.deltaY }}>
      <div className="tind" style={box ? { left: box.left, width: box.width, opacity: 1 } : { opacity: 0 }} />
      {options.map(([k, l]) => <button key={k} type="button" aria-current={value === k ? 'page' : undefined} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  )
}
