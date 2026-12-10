/*
 * The Google review link printed on the receipt (Settings → Receipt), and the few Google pages the app may open for the owner.
 * A shop's review page lives on its Google Business Profile; the owner copies the link from there.
 */

/** Hosts a Google review link can have: the short links Google Business Profile gives (g.page, g.co, goo.gl) and Google's own pages. */
const REVIEW_HOSTS = ['g.page', 'g.co', 'goo.gl', 'maps.app.goo.gl', 'share.google', 'search.google.com', 'maps.google.com', 'google.com', 'www.google.com']

/** Help pages for the owner (opened in the browser from Settings → Receipt). */
export const REVIEW_HELP = {
  business: 'https://business.google.com/',
  create: 'https://business.google.com/create',
  reviews: 'https://support.google.com/business/answer/3474122',
  placeId: 'https://developers.google.com/maps/documentation/places/web-service/place-id'
} as const

/** A message when the text is not a usable Google review link; null when it is fine (or empty: the link is optional). */
export function reviewLinkProblem(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  if (/^ChIJ[\w-]{10,}$/.test(t)) return 'That is a Place ID, not a link. Copy the review link from Google Business Profile (see "How to get my Google review link").'
  let u: URL
  try { u = new URL(t) } catch { return 'This is not a web link. A Google review link looks like https://g.page/r/…/review' }
  if (u.protocol !== 'https:') return 'The link must start with https://'
  if (!REVIEW_HOSTS.includes(u.hostname.toLowerCase())) return 'This is not a Google link. A Google review link starts with https://g.page/ or https://search.google.com/'
  return null
}

/** MARS support: the enquiry form on the Contact page of the MARS Technolabs site (Settings → Licence → Check with MARS). */
export const MARS_CONTACT_URL = 'https://marstechnolabs.com/contact#enquiry'

export const isReviewLink = (text: string): boolean => !!text.trim() && reviewLinkProblem(text) === null

/** Pages the app may open in the browser: the help pages above and a valid Google review link. Nothing else is opened. */
export function externalLinkAllowed(url: string): boolean {
  return (Object.values(REVIEW_HELP) as string[]).includes(url) || url === MARS_CONTACT_URL || isReviewLink(url)
}
