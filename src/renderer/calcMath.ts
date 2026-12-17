/**
 * The maths of the floating calculator (F8). No eval: a tiny parser over  + − × ÷ %  and decimals.
 * Shop-style percent: 200 + 10% = 220 and 200 − 10% = 180 (10% of the amount before it); 200 × 10% = 20 (plain 10 ÷ 100).
 */
export class CalcError extends Error {}

export function evaluate(s: string): number {
  const t = s.match(/\d*\.?\d+|[+−×÷%]/g) ?? []
  let i = 0
  const num = (): number => {
    const v = t[i++]
    if (v === undefined || /^[+−×÷%]$/.test(v)) throw new CalcError('Check the sum')
    return parseFloat(v)
  }
  const term = (): [number, boolean] => {
    let v = num()
    let pct = false
    if (t[i] === '%') { i++; v /= 100; pct = true }
    while (t[i] === '×' || t[i] === '÷') {
      const o = t[i++]
      let r = num()
      if (t[i] === '%') { i++; r /= 100 }
      if (o === '÷') { if (r === 0) throw new CalcError('Cannot divide by 0'); v /= r } else v *= r
      pct = false
    }
    return [v, pct]
  }
  let [v] = term()
  while (i < t.length) {
    const o = t[i++]
    if (o !== '+' && o !== '−') throw new CalcError('Check the sum')
    const [r, pct] = term()
    const d = pct ? v * r : r
    v = o === '+' ? v + d : v - d
  }
  if (!Number.isFinite(v)) throw new CalcError('Too big')
  return Math.round((v + Number.EPSILON) * 1e8) / 1e8
}

/** Indian digit grouping (1,60,000.5); decimals kept as typed. */
export function groupIN(n: string): string {
  const [a = '', b] = n.split('.')
  return Number(a).toLocaleString('en-IN') + (b !== undefined ? '.' + b : '')
}

/** a typed sum with every number grouped, for display */
export const prettySum = (s: string): string => s.replace(/\d+(\.\d*)?/g, groupIN)
