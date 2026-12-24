import { describe, expect, it } from 'vitest'
import { ACCENT, APPEARANCE, accentVars, shade } from './appearance'

describe('appearance', () => {
  it('is fixed: Deep Blue Pro with the terracotta accent, no Liquid Glass', () => {
    expect(APPEARANCE).toEqual({ look: 'blue', glass: false })
    expect(ACCENT).toBe('#B4441F')
  })
  it('shade lightens towards white and darkens towards black, like the design', () => {
    expect(shade('#000000', 0.5)).toBe('#808080')
    expect(shade('#ffffff', -0.5)).toBe('#808080')
    expect(shade('#EE5A2B', 0)).toBe('#ee5a2b')
    expect(shade('#B4441F', 1)).toBe('#ffffff')
  })
  it('makes the whole accent family from one colour', () => {
    const v = accentVars('#4968E6')
    expect(v['--accent']).toBe('#4968E6')
    expect(v['--accent-soft']).toBe(shade('#4968E6', 0.86))
    expect(v['--accent-tint']).toBe(shade('#4968E6', 0.62))
    expect(v['--hero-sh-c']).toBe('rgba(73,104,230,.32)')
    expect(v['--hero']).toContain('#4968E6 55%')
  })
})
