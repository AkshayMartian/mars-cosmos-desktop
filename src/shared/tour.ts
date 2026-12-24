import { menuParent, type MenuId, type Role } from './types'

/** The guided tour: one card per menu item the person can use, plus the top bar. Pure, so it is tested without a screen. */
export interface TourStep {
  id: string
  /** value of the data-tour attribute of the element to highlight; no target = a centred card */
  target?: string
  title: string
  text: string
}

const MENU_TEXT: Partial<Record<MenuId, { title: string; text: string }>> = {
  billing: { title: 'Billing', text: 'Scan a sticker or search an item, pick the customer, take payment and print the bill. Open it with New bill, or press F1 from any screen.' },
  alterations: { title: 'Stitching & Alteration', text: 'Book a tailoring job against a bill, print the tag, and track it from received to delivered.' },
  products: { title: 'Items', text: 'Add an item once with all its sizes and colours. Every size and colour gets its own barcode. Use Barcode on an item to print or reprint its stickers.' },
  stickers: { title: 'Print stickers', text: 'Open Products and press Print stickers to print the barcode label for every new piece, and stick it on the tag before it goes on the shelf.' },
  stockin: { title: 'Purchase Bill', text: 'Enter what arrived from the supplier, or the stock already in the shop on day 1. Then print the stickers.' },
  customers: { title: 'Customers', text: 'Customer profiles, sizes, birthdays and coins. Add the mobile number at billing to build this list.' },
  reports: { title: 'Reports', text: 'Sales, GST summary, dead stock and staff commission. Export to Excel or PDF for your CA.' },
  dayend: { title: 'Day end', text: 'Count the cash, enter expenses and close the day (the moon button at the top). A backup is taken when you close.' },
  settings: { title: 'Settings', text: 'Click your name at the top right and choose Settings: shop details, GST, receipt, printers, staff PINs, backup and the licence. Only the owner can open it.' }
}

/** `visible` = the menu ids this person actually sees (from menuFor), so the tour never points at something missing. */
export function tourSteps(role: Role, visible: MenuId[]): TourStep[] {
  const steps: TourStep[] = [{ id: 'welcome', title: 'Welcome to Mars Cosmos', text: 'A quick tour (about a minute) of where things are. You can skip it at any step.' }]
  for (const id of visible) {
    const t = MENU_TEXT[id]
    // screens that are buttons on another screen: their cards point at that screen
    if (t) steps.push({ id, target: id === 'settings' ? 'lock' : 'menu-' + (menuParent(id, visible) ?? id), ...t })
  }
  steps.push({ id: 'lock', target: 'lock', title: 'Lock', text: 'Lock the screen when you step away. The app also locks by itself after a few idle minutes. Log back in with your 4-digit PIN.' })
  steps.push({ id: 'done', title: role === 'owner' ? 'You are ready' : 'You are all set', text: 'Start with Billing for a sale, or Purchase Bill to add stock.' })
  return steps
}
