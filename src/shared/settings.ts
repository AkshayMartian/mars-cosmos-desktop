import { menuFor, type GstScheme, type MenuId, type Role } from './types'

export interface ShopSettings { name: string; phone: string; address: string; gstin: string; state: string }
export interface ReceiptSettings { footer: string; policy: string; review: string; returnDays: number; creditNoteDays: number; width: '80 mm' | '58 mm' }
export interface PrinterSettings { receipt: string; drawer: boolean }
export interface CoinSettings { on: boolean; per: number; value: number; expiryMonths: number; maxPct: number }

export interface AllSettings {
  shop: ShopSettings
  gst: GstScheme
  receipt: ReceiptSettings
  printers: PrinterSettings
  coins: CoinSettings
  /** an item size is "low" at or below this many pieces (Settings → Billing → Low-stock alert at) */
  lowStock: number
}

export interface StaffAdminRow {
  id: string; name: string; role: Role; maxDiscountPct: number; commissionPct: number
  canCancel: boolean; canChangePrice: boolean; active: boolean
  /** the saved role this person is linked to (owner-made, or an edited built-in one), and the name to show */
  customRoleId: string | null; roleName: string
  /** this person's own mobile number, printed on the receipt next to "By <name>"; '' if not set */
  phone: string
}
export type BaseRole = Exclude<Role, 'owner'>
/**
 * A role people can be given: the three built-in ones (id = 'manager' | 'cashier' | 'store') and those the owner made.
 * It opens only `menus`. `base` (the permissions behind it) follows from them, see `baseForMenus`.
 */
export interface CustomRole { id: string; name: string; base: BaseRole; menus: MenuId[]; people: number; builtIn: boolean }
export interface RoleSaveInput { id?: string; name: string; menus: MenuId[] }
export const BUILT_IN_ROLES: BaseRole[] = ['manager', 'cashier', 'store']
/**
 * The permissions a set of screens needs. A built-in role (`id`) keeps its own while they cover the screens;
 * otherwise it is the built-in role with the least permission that has every one of them.
 */
export const baseForMenus = (menus: MenuId[], id?: string): BaseRole => {
  const covers = (r: BaseRole) => menuFor(r, menus).length === menus.length
  const own = BUILT_IN_ROLES.find((r) => r === id)
  return own && covers(own) ? own : (['cashier', 'store'] as const).find(covers) ?? 'manager'
}
export interface StaffSaveInput {
  id?: string; name: string; role: Role; maxDiscountPct: number; commissionPct: number
  canCancel: boolean; canChangePrice: boolean; active: boolean
  /** id of the chosen role; when set, `role` follows that role's base */
  customRoleId?: string | null
  /** required for a new person: 4 digits */
  pin?: string
  /** this person's own mobile number, for the receipt; optional */
  phone?: string
}

export interface BackupRow { file: string; at: string; sizeBytes: number }
/** The last upload of this PC's data to the MARS cloud (MongoDB), if any. */
/** photos: the product pictures saved with the cloud backup (DigitalOcean Spaces); absent on a backup made before photos were included */
export interface CloudBackupInfo { at: string; records: number; tables: number; photos?: CloudPhotosInfo }
export interface CloudPhotosInfo { total: number; uploaded: number; failed: number; /** why photos were not saved, shown to the owner */ note?: string }
/** cloudEnabled: the shop chose the online mode (cloud backup) at onboarding; offline (local-only) shops never see the cloud options. */
export interface BackupInfo { folder: string; isDefault: boolean; copies: number; keep: number; list: BackupRow[]; cloud: CloudBackupInfo | null; cloudEnabled: boolean }

export const GST_SCHEMES: { id: GstScheme; name: string; text: string }[] = [
  { id: 'regular', name: 'Regular GST', text: 'Tax invoice with CGST and SGST on every bill' },
  { id: 'composition', name: 'Composition', text: 'Bill of supply, no GST shown' },
  { id: 'unregistered', name: 'Not registered', text: 'Plain bill, no GSTIN' }
]
export const ROLE_NAMES: Record<Role, string> = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier', store: 'Store staff' }
