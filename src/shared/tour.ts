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
  dashboard: { title: 'Dashboard', text: 'Your shop at a glance: sales, bills, best sellers, payment mix, low stock and the bills of today. Pick Today, 7 days or 30 days.' },
  billing: { title: 'Billing', text: 'Scan a sticker or search an item, pick the customer, take payment and print the bill. Open it with New bill, or press F1 from any screen.' },
  bills: { title: 'Bills', text: 'Find any past bill, reprint it, or cancel it (cancelling needs permission).' },
  returns: { title: 'Return / exchange', text: 'Open Bills and press Return / exchange. Search the old bill by number, name or mobile, pick what is coming back, and swap it or issue a credit note. Stock is corrected by itself.' },
  alterations: { title: 'Alterations', text: 'Book a tailoring job against a bill, print the tag, and track it from received to delivered.' },
  products: { title: 'Products', text: 'Add a product once with all its sizes and colours. Every size and colour gets its own barcode. You can also import from Excel.' },
  stickers: { title: 'Print stickers', text: 'Open Products and press Print stickers to print the barcode label for every new piece, and stick it on the tag before it goes on the shelf.' },
  stockin: { title: 'Purchase', text: 'Open Master and press Purchase to enter what arrived from the supplier, or the stock already in the shop on day 1. Then print the stickers.' },
  stockout: { title: 'Purchase out', text: 'Open Master and press Purchase out to scan out pieces that leave without a bill (supplier return, damage, dispatch), so the count stays right.' },
  stock: { title: 'Master', text: 'See what is in the shop, its history, and run a stock count. Differences are corrected after approval.' },
  suppliers: { title: 'Suppliers', text: 'Open Master and press Suppliers for each supplier\'s mobile, GSTIN and address, every bill they gave you, what was on it, and the uploaded bill file.' },
  customers: { title: 'Customers', text: 'Customer profiles, sizes, birthdays and coins. Add the mobile number at billing to build this list.' },
  reports: { title: 'Reports', text: 'Sales, GST summary, dead stock and staff commission. Export to Excel or PDF for your CA.' },
  dayend: { title: 'Day end', text: 'Count the cash, enter expenses and close the day (the Day end button on Dashboard, or the menu if you have no Dashboard). A backup is taken when you close.' },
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
  steps.push({ id: 'done', title: role === 'owner' ? 'You are ready' : 'You are all set', text: 'Start with Billing for a sale, or Purchase to add stock.' })
  return steps
}
