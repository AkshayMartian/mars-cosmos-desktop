import { randomUUID } from 'node:crypto'
import { reviewLinkProblem } from '@shared/review'
import { rmSync } from 'node:fs'
import { getDb } from '../db'
import type {
  AllSettings, BackupInfo, BaseRole, CoinSettings, CustomRole, PrinterSettings, ReceiptSettings, RoleSaveInput, ShopSettings, StaffAdminRow, StaffSaveInput
} from '@shared/settings'
import { baseForMenus, BUILT_IN_ROLES, ROLE_NAMES } from '@shared/settings'
import { menuFor, type GstScheme, type MenuId, type Role } from '@shared/types'
import { checkMobile } from '@shared/mobile'
import { shopErrors } from '@shared/shopValidation'
import { audit } from './auth'
import { assertFeature } from './licence'
import { backupFolder, runBackup } from './backup'
import { cloudEnabled, lastCloudBackup } from './cloudBackup'
import { markShopForSync, syncShopProfile } from './shopSync'
import { hashPin } from './pin'
import { requireRole } from './session'
import { getSetting, lowStockAt } from './settings'

/** The Settings screen: owner only, every change audited as `settings_change`. */

const put = (key: string, value: unknown): void => {
  getDb().prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value))
}
const text = (v: unknown, max = 200): string => String(v ?? '').trim().slice(0, max)
const owner = () => requireRole('owner')

const SHOP_DEFAULT = { name: '', phone: '', address: '', gstin: '', state: '', policy: 'Exchange within 7 days with this bill. No cash refund on sale items.', footer: 'Thank you! Visit again.' }
const RECEIPT_DEFAULT = { returnDays: 7, creditNoteDays: 90, width: '80 mm', review: '', footer: SHOP_DEFAULT.footer, policy: SHOP_DEFAULT.policy }
const COINS_DEFAULT: CoinSettings = { on: false, per: 100, value: 1, expiryMonths: 6, maxPct: 20 }

export function getAllSettings(): AllSettings {
  owner()
  const shop = { ...SHOP_DEFAULT, ...getSetting<Record<string, string>>('shop', {}) }
  // footer and policy live in the receipt setting; an older shop setting is the fallback
  const receipt = { ...RECEIPT_DEFAULT, footer: shop.footer, policy: shop.policy, ...getSetting<Partial<ReceiptSettings>>('receipt', {}) }
  const printers = { receipt: '', drawer: false, ...getSetting<Partial<PrinterSettings>>('printers', {}) }
  return {
    shop: { name: shop.name, phone: shop.phone, address: shop.address, gstin: shop.gstin, state: shop.state },
    gst: getSetting<GstScheme>('gst_scheme', 'regular'),
    receipt: { footer: receipt.footer, policy: receipt.policy, review: receipt.review, returnDays: receipt.returnDays, creditNoteDays: receipt.creditNoteDays, width: receipt.width === '58 mm' ? '58 mm' : '80 mm' },
    printers,
    coins: { ...COINS_DEFAULT, ...getSetting<Partial<CoinSettings>>('coins', {}) },
    lowStock: lowStockAt()
  }
}

export function saveShop(s: ShopSettings): ShopSettings {
  const a = owner()
  const clean = { name: text(s.name, 80), phone: text(s.phone, 20), address: text(s.address, 200), gstin: text(s.gstin, 15).toUpperCase(), state: text(s.state, 40) }
  const bad = Object.values(shopErrors({ ...clean, name: String(s.name ?? ''), phone: String(s.phone ?? ''), address: String(s.address ?? ''), gstin: String(s.gstin ?? ''), state: String(s.state ?? '') }))[0]
  if (bad) throw new Error(bad)
  const { name, gstin } = clean
  const phone = checkMobile(clean.phone, true) // stored as the plain 10 digits
  const next = { ...getSetting<Record<string, unknown>>('shop', {}), name, phone, address: clean.address, gstin, state: clean.state }
  put('shop', next)
  put('shop_seeded', false) // typed or confirmed here now
  audit(a.id, 'settings_change', { key: 'shop' })
  // the name and phone also go to MARS (MongoDB); offline: sent later, at the next licence check
  markShopForSync()
  void syncShopProfile()
  return getAllSettings().shop
}

export function saveGst(scheme: GstScheme): GstScheme {
  const a = owner()
  if (!['regular', 'composition', 'unregistered'].includes(scheme)) throw new Error('Choose a GST type.')
  put('gst_scheme', scheme)
  audit(a.id, 'settings_change', { key: 'gst_scheme', scheme })
  return scheme
}

export function saveReceipt(r: ReceiptSettings): ReceiptSettings {
  const a = owner()
  if (!Number.isInteger(r.returnDays) || r.returnDays < 0 || r.returnDays > 365) throw new Error('Return window must be 0 to 365 days.')
  if (!Number.isInteger(r.creditNoteDays) || r.creditNoteDays < 1 || r.creditNoteDays > 730) throw new Error('Credit note validity must be 1 to 730 days.')
  if (!['80 mm', '58 mm'].includes(r.width)) throw new Error('Choose the paper width.')
  const review = text(r.review, 300)
  const bad = reviewLinkProblem(review)
  if (bad) throw new Error('Google review link: ' + bad)
  put('receipt', { ...getSetting<Record<string, unknown>>('receipt', {}), footer: text(r.footer, 120), policy: text(r.policy, 300), returnDays: r.returnDays, creditNoteDays: r.creditNoteDays, width: r.width, review })
  audit(a.id, 'settings_change', { key: 'receipt' })
  return getAllSettings().receipt
}

export function savePrinters(p: PrinterSettings): PrinterSettings {
  const a = owner()
  put('printers', { receipt: text(p.receipt, 120), drawer: !!p.drawer })
  audit(a.id, 'settings_change', { key: 'printers' })
  return getAllSettings().printers
}

export function saveCoins(c: CoinSettings): CoinSettings {
  const a = owner()
  assertFeature('coins')
  if (!Number.isInteger(c.per) || c.per < 1) throw new Error('"1 coin for every ₹" must be a whole number, 1 or more.')
  if (!Number.isFinite(c.value) || c.value <= 0) throw new Error('A coin must be worth more than ₹0.')
  if (!Number.isInteger(c.expiryMonths) || c.expiryMonths < 1 || c.expiryMonths > 60) throw new Error('Coins expire after 1 to 60 months.')
  if (!Number.isInteger(c.maxPct) || c.maxPct < 0 || c.maxPct > 100) throw new Error('Max use per bill must be 0 to 100%.')
  put('coins', { on: !!c.on, per: c.per, value: c.value, expiryMonths: c.expiryMonths, maxPct: c.maxPct })
  audit(a.id, 'settings_change', { key: 'coins', on: !!c.on })
  return getAllSettings().coins
}

export function saveLowStock(n: number): number {
  const a = owner()
  if (!Number.isInteger(n) || n < 1 || n > 20) throw new Error('Low-stock alert must be a whole number from 1 to 20.')
  put('low_stock', n)
  audit(a.id, 'settings_change', { key: 'low_stock', value: n })
  return lowStockAt()
}

/* ---------- staff ---------- */

const ROLES: Role[] = ['owner', 'manager', 'cashier', 'store']
type Raw = { id: string; name: string; role: Role; max_discount_pct: number; commission_pct: number; can_cancel: number; can_change_price: number; active: number; custom_role_id: string | null; role_name: string | null; phone: string }
const toRow = (r: Raw): StaffAdminRow => ({
  id: r.id, name: r.name, role: r.role, maxDiscountPct: r.max_discount_pct, commissionPct: r.commission_pct,
  canCancel: !!r.can_cancel, canChangePrice: !!r.can_change_price, active: !!r.active,
  customRoleId: r.role_name ? r.custom_role_id : null, roleName: r.role_name ?? ROLE_NAMES[r.role],
  // the owner's number MARS has from onboarding fills the box until another is typed
  phone: r.phone || (r.role === 'owner' ? getSetting<string>('owner_mobile', '') : '')
})

export function listStaffAdmin(): StaffAdminRow[] {
  owner()
  return (getDb().prepare(`SELECT s.id,s.name,s.role,s.max_discount_pct,s.commission_pct,s.can_cancel,s.can_change_price,s.active,s.custom_role_id,s.phone,r.name AS role_name
    FROM staff s LEFT JOIN roles r ON r.id=COALESCE(s.custom_role_id,s.role) ORDER BY s.rowid`).all() as Raw[]).map(toRow)
}

/* ---------- roles ---------- */

type RoleRow = { id: string; name: string; base: BaseRole; menus: string }

export function listRoles(): CustomRole[] {
  owner()
  const db = getDb()
  const saved = db.prepare('SELECT id,name,base,menus FROM roles ORDER BY name').all() as RoleRow[]
  const count = db.prepare("SELECT COUNT(*) AS n FROM staff WHERE COALESCE(custom_role_id,role)=? AND role<>'owner'")
  const people = (id: string) => (count.get(id) as { n: number }).n
  const out = (r: RoleRow, builtIn: boolean): CustomRole => ({ ...r, menus: JSON.parse(r.menus) as MenuId[], people: people(r.id), builtIn })
  // a built-in role has a row only once the owner has edited it
  const builtIn = BUILT_IN_ROLES.map((id) => out(saved.find((r) => r.id === id)
    ?? { id, name: ROLE_NAMES[id], base: id, menus: JSON.stringify(menuFor(id).map((m) => m.id)) }, true))
  return [...builtIn, ...saved.filter((r) => !(BUILT_IN_ROLES as string[]).includes(r.id)).map((r) => out(r, false))]
}

export function saveRole(i: RoleSaveInput): CustomRole[] {
  const a = owner()
  const db = getDb()
  const name = text(i.name, 40)
  if (!name) throw new Error('Role name is required.')
  const all = listRoles()
  const cur = i.id ? all.find((r) => r.id === i.id) : undefined
  if (i.id && !cur) throw new Error('Role not found.')
  const taken = [ROLE_NAMES.owner, ...all.filter((r) => r.id !== i.id).map((r) => r.name)]
  if (taken.some((n) => n.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a role called "${name}".`)
  const menus = menuFor('manager', i.menus ?? []).map((m) => m.id) // every screen but Settings, which is the owner's alone
  if (!menus.length) throw new Error('Tick at least one screen.')
  const base = baseForMenus(menus, i.id)
  const id = i.id ?? randomUUID()
  db.transaction(() => {
    db.prepare('INSERT INTO roles (id,name,base,menus) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,base=excluded.base,menus=excluded.menus')
      .run(id, name, base, JSON.stringify(menus))
    // link people who had a built-in role before it was edited, so they stay in it when its permissions change
    if (cur?.builtIn) db.prepare('UPDATE staff SET custom_role_id=? WHERE custom_role_id IS NULL AND role=?').run(id, id)
    db.prepare("UPDATE staff SET role=? WHERE custom_role_id=? AND role<>'owner'").run(base, id)
  })()
  audit(a.id, 'settings_change', { key: 'role', id, name })
  return listRoles()
}

export function deleteRole(id: string): CustomRole[] {
  const a = owner()
  const role = listRoles().find((r) => r.id === id)
  if (!role) throw new Error('Role not found.')
  if (role.builtIn) throw new Error(`The role "${role.name}" cannot be deleted. You can edit it.`)
  if (role.people) throw new Error(`${role.people === 1 ? '1 person has' : `${role.people} people have`} the role "${role.name}". Give them another role first.`)
  getDb().prepare('DELETE FROM roles WHERE id=?').run(id)
  audit(a.id, 'settings_change', { key: 'role', id, name: role.name, deleted: true })
  return listRoles()
}

export function saveStaff(i: StaffSaveInput): StaffAdminRow[] {
  const a = owner()
  const db = getDb()
  const name = text(i.name, 60)
  if (!name) throw new Error('Name is required.')
  const picked = i.customRoleId || i.role
  const custom = db.prepare('SELECT id,base FROM roles WHERE id=?').get(picked) as { id: string; base: BaseRole } | undefined
  if (i.customRoleId && !custom && !(BUILT_IN_ROLES as string[]).includes(picked)) throw new Error('Choose a role.')
  const wanted: Role = custom?.base ?? picked as Role
  if (!ROLES.includes(wanted)) throw new Error('Choose a role.')
  if (!Number.isFinite(i.maxDiscountPct) || i.maxDiscountPct < 0 || i.maxDiscountPct > 100) throw new Error('Max discount must be 0 to 100%.')
  if (!Number.isFinite(i.commissionPct) || i.commissionPct < 0 || i.commissionPct > 100) throw new Error('Commission must be 0 to 100%.')
  const phone = checkMobile(i.phone)
  if (i.id) {
    const cur = db.prepare('SELECT role FROM staff WHERE id=?').get(i.id) as { role: Role } | undefined
    if (!cur) throw new Error('Staff member not found.')
    const role = cur.role === 'owner' ? 'owner' : wanted === 'owner' ? cur.role : wanted // the owner role is never given or taken here
    const active = cur.role === 'owner' ? true : i.active
    if (i.id === a.id && !i.active) throw new Error('You cannot make yourself inactive.')
    db.prepare('UPDATE staff SET name=?,role=?,max_discount_pct=?,commission_pct=?,can_cancel=?,can_change_price=?,active=?,custom_role_id=?,phone=? WHERE id=?')
      .run(name, role, i.maxDiscountPct, i.commissionPct, i.canCancel ? 1 : 0, i.canChangePrice ? 1 : 0, active ? 1 : 0, role === 'owner' ? null : custom?.id ?? null, phone, i.id)
    audit(a.id, 'staff_save', { id: i.id, name })
  } else {
    if (wanted === 'owner') throw new Error('There is one owner. Choose Manager, Cashier or Store staff.')
    const pin = i.pin ?? ''
    if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be 4 digits.')
    const id = randomUUID()
    db.prepare('INSERT INTO staff (id,name,role,pin_hash,must_change_pin,max_discount_pct,commission_pct,can_cancel,can_change_price,active,custom_role_id,phone) VALUES (?,?,?,?,0,?,?,?,?,?,?,?)')
      .run(id, name, wanted, hashPin(pin), i.maxDiscountPct, i.commissionPct, i.canCancel ? 1 : 0, i.canChangePrice ? 1 : 0, i.active ? 1 : 0, custom?.id ?? null, phone)
    audit(a.id, 'staff_save', { id, name, new: true })
  }
  return listStaffAdmin()
}

/** The owner sets a new PIN for someone (any 4 digits). */
export function setStaffPin(staffId: string, pin: string): void {
  const a = owner()
  const s = getDb().prepare('SELECT role,name FROM staff WHERE id=?').get(staffId) as { role: Role; name: string } | undefined
  if (!s) throw new Error('Staff member not found.')
  if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be 4 digits.')
  getDb().prepare('UPDATE staff SET pin_hash=?,must_change_pin=0,failed_attempts=0,locked_until=0 WHERE id=?').run(hashPin(pin), staffId)
  audit(a.id, 'pin_change', { id: staffId, by: 'owner' })
}

/** The first-run wizard is finished (or skipped): the owner is not asked again. */
export function finishSetup(): true {
  const a = owner()
  put('setup_done', true)
  audit(a.id, 'settings_change', { key: 'setup_done' })
  return true
}

/* ---------- backup ---------- */

export function backupInfo(): BackupInfo {
  owner()
  const rows = getDb().prepare('SELECT file,at,size_bytes AS sizeBytes FROM backups ORDER BY id DESC').all() as BackupInfo['list']
  return { folder: backupFolder(), isDefault: !getSetting<string>('backup_folder', ''), copies: rows.length, keep: 30, list: rows, cloud: lastCloudBackup(), cloudEnabled: cloudEnabled() }
}

export function saveBackupFolder(folder: string): BackupInfo {
  const a = owner()
  put('backup_folder', text(folder, 400))
  audit(a.id, 'settings_change', { key: 'backup_folder' })
  return backupInfo()
}

export function backupNow(): BackupInfo {
  const a = owner()
  const r = runBackup()
  audit(a.id, 'backup', { file: r.file })
  return backupInfo()
}

/** Deletes one backup from the list: the file (if it is still there) and its row. Only files this app made can be deleted. */
export function deleteBackup(file: string): BackupInfo {
  const a = owner()
  const d = getDb()
  const row = d.prepare('SELECT id FROM backups WHERE file=?').get(String(file ?? '')) as { id: number } | undefined
  if (!row) throw new Error('That backup is not in the list.')
  try { rmSync(file, { force: true }) } catch {
    throw new Error('Could not delete the file. Close any program that has it open, or check the drive is connected, and try again.')
  }
  d.prepare('DELETE FROM backups WHERE id=?').run(row.id)
  audit(a.id, 'backup_delete', { file })
  return backupInfo()
}
