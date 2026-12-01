import { describe, expect, it } from 'vitest'
import { accentVars, isAccent, isLook, shade, wipeRadius } from './appearance'

describe('appearance', () => {
  it('knows the two looks and the nine accents', () => {
    expect(isLook('pill') && isLook('blue')).toBe(true)
    expect(isLook('dark')).toBe(false)
    expect(isAccent('rust') && isAccent('slate')).toBe(true)
    expect(isAccent('pink')).toBe(false)
  })
  it('shade lightens towards white and darkens towards black, like the design', () => {
    expect(shade('#000000', 0.5)).toBe('#808080')
    expect(shade('#ffffff', -0.5)).toBe('#808080')
    expect(shade('#EE5A2B', 0)).toBe('#ee5a2b')
    expect(shade('#EE5A2B', 1)).toBe('#ffffff')
  })
  it('makes the whole accent family from one colour', () => {
    const v = accentVars('#4968E6')
    expect(v['--accent']).toBe('#4968E6')
    expect(v['--accent-soft']).toBe(shade('#4968E6', 0.86))
    expect(v['--accent-tint']).toBe(shade('#4968E6', 0.62))
    expect(v['--hero-sh-c']).toBe('rgba(73,104,230,.32)')
    expect(v['--hero']).toContain('#4968E6 55%')
  })
  it('the switch wipe reaches the farthest corner', () => {
    expect(wipeRadius(0, 0, 300, 400)).toBe(500)
    expect(wipeRadius(150, 200, 300, 400)).toBe(250)
  })
})
