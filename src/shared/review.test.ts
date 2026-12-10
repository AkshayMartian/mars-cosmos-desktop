import { describe, expect, it } from 'vitest'
import { externalLinkAllowed, isReviewLink, MARS_CONTACT_URL, REVIEW_HELP, reviewLinkProblem } from './review'

describe('Google review link', () => {
  it('accepts the links Google Business Profile gives, and an empty box', () => {
    for (const ok of ['', '  ', 'https://g.page/r/CabcdEFGH12345/review', 'https://search.google.com/local/writereview?placeid=ChIJabc123', 'https://maps.app.goo.gl/AbC123', 'https://www.google.com/maps/place/My+Shop', 'https://g.co/kgs/abc']) {
      expect(reviewLinkProblem(ok)).toBeNull()
    }
  })
  it('explains a Place ID, plain text, http and other sites', () => {
    expect(reviewLinkProblem('ChIJN1t_tDeuEmsRUsoyG83frY4')).toMatch(/Place ID/)
    expect(reviewLinkProblem('my shop review')).toMatch(/not a web link/)
    expect(reviewLinkProblem('http://g.page/r/abc/review')).toMatch(/https/)
    expect(reviewLinkProblem('https://www.justdial.com/shop')).toMatch(/not a Google link/)
    expect(reviewLinkProblem('https://google.com.evil.example/r')).toMatch(/not a Google link/)
  })
  it('opens only the help pages and a valid review link in the browser', () => {
    expect(externalLinkAllowed(REVIEW_HELP.business)).toBe(true)
    expect(externalLinkAllowed('https://g.page/r/abc/review')).toBe(true)
    expect(isReviewLink('')).toBe(false)
    expect(externalLinkAllowed(MARS_CONTACT_URL)).toBe(true)
    expect(externalLinkAllowed('https://example.com/phish')).toBe(false)
    expect(externalLinkAllowed('file:///C:/Windows/System32/calc.exe')).toBe(false)
  })
})
