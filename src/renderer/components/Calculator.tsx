import { useCallback, useEffect, useRef, useState } from 'react'
import { CalcError, evaluate, groupIN, prettySum } from '../calcMath'

/** [label, class, action] */
const KEYS: [string, string, string][] = [
  ['C', 'fn', 'clear'], ['⌫', 'fn', 'back'], ['%', 'fn', '%'], ['÷', 'op', '÷'],
  ['7', '', '7'], ['8', '', '8'], ['9', '', '9'], ['×', 'op', '×'],
  ['4', '', '4'], ['5', '', '5'], ['6', '', '6'], ['−', 'op', '−'],
  ['1', '', '1'], ['2', '', '2'], ['3', '', '3'], ['+', 'op', '+'],
  ['0', 'zero', '0'], ['.', '', '.'], ['=', 'eq', '=']
]
const KEYMAP: Record<string, string> = { '*': '×', x: '×', X: '×', '/': '÷', '-': '−', Enter: '=', '=': '=', Backspace: 'back', Delete: 'clear', c: 'clear', C: 'clear', '%': '%', ',': '.' }
const OPS = '+−×÷'
const endsOp = (s: string) => /[+−×÷]$/.test(s)

// kept while the app runs, so closing and opening again brings back the last sum and its place
const kept = { expr: '', result: null as number | null, pos: null as { x: number; y: number } | null }

/** The floating calculator (F8 opens and closes it; Esc closes). It follows the look, glass and accent like every dialog. */
export function Calculator({ onClose }: { onClose: () => void }) {
  const [expr, setExpr] = useState(kept.expr)
  const [result, setResult] = useState<number | null>(kept.result)
  const [err, setErr] = useState('')
  const [pos, setPos] = useState(kept.pos)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const [pressed, setPressed] = useState('')

  useEffect(() => { kept.expr = expr; kept.result = result; kept.pos = pos }, [expr, result, pos])
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [])

  const press = useCallback((a: string) => {
    setErr('')
    if (/^[0-9]$/.test(a)) {
      const base = result !== null ? '' : expr
      setResult(null)
      setExpr((/(^|[+−×÷])0$/.test(base) ? base.slice(0, -1) : base) + a)
    } else if (a === '.') {
      const base = result !== null ? '' : expr
      setResult(null)
      const last = base.split(/[+−×÷]/).pop() ?? ''
      if (last.includes('.')) return setExpr(base)
      setExpr(base + (last === '' ? '0.' : '.'))
    } else if (OPS.includes(a)) {
      const base = result !== null ? String(result) : expr
      setResult(null)
      if (!base) return setExpr(a === '−' ? '0−' : '')
      setExpr(endsOp(base) ? base.slice(0, -1) + a : base + a)
    } else if (a === '%') {
      const base = result !== null ? String(result) : expr
      setResult(null)
      setExpr(/[\d.]$/.test(base) ? base + '%' : base)
    } else if (a === 'back') {
      if (result !== null) setResult(null)
      else setExpr(expr.slice(0, -1))
    } else if (a === 'clear') {
      setExpr(''); setResult(null)
    } else if (a === '=') {
      if (!expr || result !== null) return
      const sum = expr.replace(/[+−×÷]$/, '')
      try {
        setResult(evaluate(sum))
      } catch (e) { setErr(e instanceof CalcError ? e.message : 'Check the sum') }
    }
  }, [expr, result])

  // the keyboard: not while the person types in another box (a name, a discount, the scan box)
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key === 'F8') return
      const el = e.target as HTMLElement | null
      const inside = !!el && !!box.current?.contains(el)
      // capture phase + stopPropagation: Esc must not also clear the bill in Billing, nor digits reach a screen's own key handler.
      // Esc closes the calculator even from another box (the scan box is usually focused in Billing); digits and operators are left to that box.
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return }
      if (!inside && el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      const a = /^[0-9+.]$/.test(e.key) ? e.key : KEYMAP[e.key]
      if (!a) return
      e.preventDefault()
      e.stopPropagation()
      press(a)
      setPressed(a)
      window.setTimeout(() => setPressed(''), 90)
    }
    window.addEventListener('keydown', f, true)
    return () => window.removeEventListener('keydown', f, true)
  }, [press, onClose])

  const live = (() => {
    if (result !== null) return groupIN(String(result))
    if (!expr) return '0'
    try { return groupIN(String(evaluate(expr.replace(/[+−×÷]$/, '')))) } catch { return groupIN(/[\d.]+$/.exec(expr)?.[0] ?? '0') }
  })()
  const shown = err || live

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button') || !box.current) return
    const r = box.current.getBoundingClientRect()
    drag.current = { x: e.clientX - r.left, y: e.clientY - r.top }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || !box.current) return
    setPos({ x: Math.max(0, Math.min(window.innerWidth - box.current.offsetWidth, e.clientX - d.x)), y: Math.max(0, Math.min(window.innerHeight - box.current.offsetHeight, e.clientY - d.y)) })
  }

  return (
    <div className="calc" ref={box} role="dialog" aria-label="Calculator" tabIndex={-1} style={pos ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' } : undefined}>
      <div className="chead" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={() => { drag.current = null }}>
        <b>Calculator</b><span className="hint">F8</span>
        <button className="x" onClick={onClose} title="Close (Esc)" aria-label="Close calculator">✕</button>
      </div>
      <div className="cscreen">
        <div className="cexpr"><span>{expr ? prettySum(expr) : ''}</span></div>
        <div className={'cval' + (err ? ' err' : '')} style={!err && shown.length > 10 ? { fontSize: shown.length > 13 ? 22 : 27 } : undefined}>{shown}</div>
      </div>
      <div className="ckeys">
        {KEYS.map(([t, c, a]) => <button key={a} className={'ck ' + c + (pressed === a ? ' press' : '')} onClick={() => press(a)}>{t}</button>)}
      </div>
      <div className="cfoot">Enter = equals · Backspace = delete</div>
    </div>
  )
}
