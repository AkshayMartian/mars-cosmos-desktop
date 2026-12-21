export type Role = 'owner' | 'manager' | 'cashier' | 'store'
export type GstScheme = 'regular' | 'composition' | 'unregistered'

/** How GST is decided for a category. 'auto' = clothing: 5% up to Rs 2,500 per piece, else 18%. */
export interface GstRule {
  mode: 'auto' | 'fixed' | 'exempt'
  rate: number
}

export interface StaffPublic {
  id: string
  name: string
  /** the built-in role: decides what the person is allowed to do */
  role: Role
  /** set only for a role the owner made */
  roleName?: string
  /** set only for a role the owner made: the screens it can open */
  menus?: MenuId[]
}

export interface LoginResult {
  ok: boolean
  staff?: StaffPublic
  error?: string
  /** seconds until the account unlocks, when locked */
  lockedFor?: number
}

export interface AppInfo {
  shopName: string
  counter: string
  idleMinutes: number
  /** false on a brand-new install: the owner is walked through shop, GST and printers after the first login */
  setupDone: boolean
  /** days since the newest backup (null = never); `backupWarn` = older than 2 days while the shop has data */
  backupDays: number | null
  backupWarn: boolean
  /** false until the owner has made a recovery code (the way back in if the owner PIN is forgotten) */
  recoveryCodeSet: boolean
  /** the guided tour was shown (or skipped) once for this shop; a new activation shows it again */
  tourDone: boolean
}

export type MenuId =
  | 'dashboard' | 'billing' | 'bills' | 'returns' | 'alterations'
  | 'products' | 'stickers' | 'stockin' | 'stockout' | 'stock' | 'suppliers'
  | 'customers' | 'reports' | 'dayend' | 'settings'

export const MENU: { id: MenuId; label: string; key?: string; roles: Role[]; group: number }[] = [
  { id: 'dashboard', label: 'Dashboard', roles: ['owner', 'manager'], group: 1 },
  { id: 'billing', label: 'Billing', key: 'F1', roles: ['owner', 'manager', 'cashier'], group: 1 },
  { id: 'stock', label: 'Master', roles: ['owner', 'manager', 'store'], group: 1 },
  { id: 'products', label: 'Products', roles: ['owner', 'manager', 'cashier', 'store'], group: 1 },
  { id: 'bills', label: 'Bills', roles: ['owner', 'manager', 'cashier'], group: 1 },
  { id: 'customers', label: 'Customers', roles: ['owner', 'manager', 'cashier'], group: 1 },
  { id: 'alterations', label: 'Alterations', roles: ['owner', 'manager', 'cashier', 'store'], group: 1 },
  { id: 'reports', label: 'Reports', roles: ['owner', 'manager'], group: 1 },
  { id: 'returns', label: 'Return / exchange', roles: ['owner', 'manager', 'cashier'], group: 1 },
  { id: 'stickers', label: 'Print stickers', roles: ['owner', 'manager', 'store'], group: 1 },
  { id: 'stockin', label: 'Purchase', roles: ['owner', 'manager', 'store'], group: 1 },
  { id: 'stockout', label: 'Purchase out', roles: ['owner', 'manager', 'store'], group: 1 },
  { id: 'suppliers', label: 'Suppliers', roles: ['owner', 'manager', 'store'], group: 1 },
  { id: 'dayend', label: 'Day end', roles: ['owner', 'manager', 'cashier'], group: 1 },
  { id: 'settings', label: 'Settings', roles: ['owner'], group: 1 }
]

/**
 * Menu items switched on right now. The others stay defined in MENU above but are hidden until their
 * milestone is ready: add an id here to show it (and register its screen in renderer/App.tsx).
 */
export const ENABLED: MenuId[] = ['dashboard', 'billing', 'bills', 'returns', 'alterations', 'products', 'stickers', 'stockin', 'stockout', 'stock', 'suppliers', 'customers', 'dayend', 'reports', 'settings']

/** Screens opened from a button on another screen: they have no side-menu entry for anyone who has that other screen. */
const OPENED_FROM: Partial<Record<MenuId, MenuId>> = { stockin: 'stock', stockout: 'stock', stickers: 'products', returns: 'bills', suppliers: 'stock', dayend: 'dashboard' }
export const menuParent = (id: MenuId, visible: MenuId[]): MenuId | undefined => {
  const from = OPENED_FROM[id]
  return from && visible.includes(from) ? from : undefined
}

/** `only` = the screens of a role the owner made; it can narrow the built-in role's screens, never add to them. */
export const menuFor = (role: Role, only?: MenuId[]) => MENU.filter((m) => ENABLED.includes(m.id) && m.roles.includes(role) && (!only || only.includes(m.id)))

/** First screen after login: the first menu item this person can see. */
export const homeFor = (role: Role, only?: MenuId[]): MenuId => menuFor(role, only)[0]?.id ?? 'products'
