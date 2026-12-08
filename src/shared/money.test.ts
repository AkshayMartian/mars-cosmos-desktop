import { describe, expect, it } from 'vitest'
import { cleanAmountInput, discountedPrice, mrpOffer, offerText } from './money'

describe('cleanAmountInput (typing a discount)', () => {
  it('never starts with 0: "0" is nothing and "05" is 5', () => {
    expect(cleanAmountInput('0')).toBe('')
    expect(cleanAmountInput('00')).toBe('')
    expect(cleanAmountInput('05')).toBe('5')
    expect(cleanAmountInput('007')).toBe('7')
    expect(cleanAmountInput('10')).toBe('10')
    expect(cleanAmountInput('100')).toBe('100')
  })
  it('allows rupees and paise, typed as .5 or 12.5', () => {
    expect(cleanAmountInput('.')).toBe('0.')
    expect(cleanAmountInput('.5')).toBe('0.5')
    expect(cleanAmountInput('12.5')).toBe('12.5')
    expect(cleanAmountInput('12.567')).toBe('12.56')
    expect(cleanAmountInput('1.2.3')).toBe('1.23')
  })
  it('drops letters, minus and spaces', () => {
    expect(cleanAmountInput('-5')).toBe('5')
    expect(cleanAmountInput('a1b2')).toBe('12')
    expect(cleanAmountInput(' ')).toBe('')
  })
  it('cuts a bigger number back to the most allowed', () => {
    expect(cleanAmountInput('500', 299.9)).toBe('299.9')
    expect(cleanAmountInput('250', 299.9)).toBe('250')
    expect(cleanAmountInput('5', 0)).toBe('')
  })
})

describe('discount on the MRP while adding a product', () => {
  it('a percentage or a flat amount off; never free or below', () => {
    expect(discountedPrice(99_900, 'percent', '10')).toBe(89_910)
    expect(discountedPrice(99_900, 'flat', '100')).toBe(89_900)
    expect(discountedPrice(99_900, 'percent', '0.5')).toBe(99_401)
    expect(discountedPrice(99_900, 'percent', '100')).toBeNull()
    expect(discountedPrice(99_900, 'flat', '999')).toBeNull()
    expect(discountedPrice(0, 'flat', '10')).toBeNull()
  })
  it('billing says it as typed while it still matches the price, else as a flat amount', () => {
    expect(offerText(mrpOffer(80_000, 72_000, 'percent', 10)!)).toBe('10% off')
    expect(offerText(mrpOffer(80_000, 70_000, 'flat', 100)!)).toBe('Flat ₹100 off')
    expect(offerText(mrpOffer(80_000, 70_000, 'percent', 10)!)).toBe('Flat ₹100 off') // price changed since
    expect(offerText(mrpOffer(80_000, 70_000, '', 0)!)).toBe('Flat ₹100 off')
    expect(mrpOffer(80_000, 80_000, 'percent', 10)).toBeNull()
  })
})
