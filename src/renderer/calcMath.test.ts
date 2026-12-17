import { describe, expect, it } from 'vitest'
import { evaluate, groupIN, prettySum } from './calcMath'

describe('calculator maths', () => {
  it('adds, subtracts, multiplies and divides with the usual order', () => {
    expect(evaluate('1600+800')).toBe(2400)
    expect(evaluate('5+3×2')).toBe(11)
    expect(evaluate('10÷4')).toBe(2.5)
    expect(evaluate('100−30−20')).toBe(50)
  })
  it('does not show floating point noise', () => { expect(evaluate('0.1+0.2')).toBe(0.3) })
  it('percent is shop-style: of the amount before it after + or −, plain after × ÷', () => {
    expect(evaluate('200+10%')).toBe(220)
    expect(evaluate('2400−10%')).toBe(2160)
    expect(evaluate('100−20%−10%')).toBe(72)
    expect(evaluate('200×10%')).toBe(20)
    expect(evaluate('50%')).toBe(0.5)
  })
  it('refuses dividing by zero and broken sums', () => {
    expect(() => evaluate('5÷0')).toThrow('Cannot divide by 0')
    expect(() => evaluate('5+')).toThrow('Check the sum')
    expect(() => evaluate('')).toThrow('Check the sum')
  })
  it('groups digits the Indian way', () => {
    expect(groupIN('160000')).toBe('1,60,000')
    expect(groupIN('1234.50')).toBe('1,234.50')
    expect(prettySum('1600+800.5×2')).toBe('1,600+800.5×2')
  })
})
