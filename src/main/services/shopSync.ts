import { getDb } from '../db'
import { licenceIdentity, licenceStatus, serverRequest } from './licence'
import { getSetting } from './settings'

/**
 * The shop name and phone from Settings -> Shop are sent to the MARS server (MongoDB `shops.name` / `contactNumber`),
 * so the admin website shows what the shop typed. Saving marks the details as "to send"; they are sent at once and,
 * if the PC is offline or not activated yet, again at the next start and every licence check until the server has them.
 */
const PENDING = 'shop_sync_pending'

export function markShopForSync(): void {
  getDb().prepare("INSERT INTO settings (key,value) VALUES (?, 'true') ON CONFLICT(key) DO UPDATE SET value='true'").run(PENDING)
}

let running: Promise<boolean> | null = null

/** Sends the shop details if they are waiting. Never throws: returns true when the server has them. */
export function syncShopProfile(): Promise<boolean> {
  if (!getSetting<boolean>(PENDING, false)) return Promise.resolve(true)
  running ??= (async () => {
    try {
      if (licenceStatus().state === 'none') return false
      const shop = getSetting<{ name?: string; phone?: string }>('shop', {})
      const name = String(shop.name ?? '').trim()
      if (name.length < 2) return false
      await serverRequest('POST', '/v1/shop/profile', { ...licenceIdentity(), name, phone: String(shop.phone ?? '').trim() })
      // only clear when nothing newer was saved while this was being sent
      const now = getSetting<{ name?: string; phone?: string }>('shop', {})
      if (String(now.name ?? '').trim() === name && String(now.phone ?? '').trim() === String(shop.phone ?? '').trim()) getDb().prepare('DELETE FROM settings WHERE key=?').run(PENDING)
      return true
    } catch (e) {
      console.warn('[mars-pos] shop details not sent to MARS yet:', e instanceof Error ? e.message : e)
      return false
    } finally { running = null }
  })()
  return running
}
