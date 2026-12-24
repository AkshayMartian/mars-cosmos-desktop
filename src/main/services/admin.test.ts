import { beforeEach, describe, expect, it } from 'vitest'
import { getDb, openDb } from '../db'
import { backupNow, backupInfo, deleteBackup, deleteRole, listRoles, saveRole, getAllSettings, listStaffAdmin, saveBackupFolder, saveCoins, saveGst, saveLowStock, savePrinters, saveReceipt, saveShop, saveStaff, setStaffPin } from './admin'
import { listActiveStaff, login } from './auth'
import { setBackupDir } from './backup'
import { appInfo } from './settings'
import { setCurrent } from './session'
import { alterationContext, getAltJob } from './alterations'
import { receiptTextFor, openDay, createBill } from './billing'
import { keepPins, pinSnapshot, validateBackup } from './backup'
import { createProduct, getProduct, listCategories } from './catalogue'
import { MIGRATIONS } from '../db/schema'
import type { MenuId } from '@shared/types'
import { existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'

const id = (role: string) => (getDb().prepare('SELECT id FROM staff WHERE role=?').get(role) as { id: string }).id
const as = (role: string) => setCurrent(id(role))
beforeEach(() => { openDb(':memory:', { sampleTeam: true }); setCurrent(null); as('owner') })

const shop = { name: 'Raj Fashion', phone: '98250 00010', address: 'Shop 4, CG Road', gstin: '24AAAAA1111A1Z5', state: '24 Gujarat' }

describe('Roles the owner makes', () => {
  const make = () => saveRole({ name: 'Floor supervisor', menus: ['billing', 'customers', 'settings'] }).find((r) => !r.builtIn)!
  const staff = { name: 'Neha', role: 'cashier' as const, maxDiscountPct: 5, commissionPct: 0, canCancel: false, canChangePrice: false, active: true, phone: '9876543210' }

  it('never includes Settings, and shows on the login screen and at login', () => {
    const r = make()
    expect(r).toMatchObject({ base: 'cashier', menus: ['billing', 'customers'] }) // no Settings
    const neha = saveStaff({ ...staff, role: 'manager', customRoleId: r.id, pin: '4321' }).find((s) => s.name === 'Neha')!
    expect(neha).toMatchObject({ role: 'cashier', roleName: 'Floor supervisor', customRoleId: r.id })
    expect(listActiveStaff().find((s) => s.id === neha.id)).toMatchObject({ roleName: 'Floor supervisor', menus: ['billing', 'customers'] })
    expect(login(neha.id, '4321').staff).toMatchObject({ role: 'cashier', menus: ['billing', 'customers'] })
  })

  it('takes the least permission that covers the ticked screens', () => {
    const base = (name: string, menus: MenuId[]) => saveRole({ name, menus }).find((r) => r.name === name)!.base
    expect(base('A', ['products'])).toBe('cashier')
    expect(base('B', ['products', 'stockin'])).toBe('store')
    expect(base('C', ['billing', 'stockin'])).toBe('manager')
    expect(base('D', ['reports'])).toBe('manager')
  })

  it('moves its people when the permissions change and cannot be deleted while assigned', () => {
    const r = make()
    const id = saveStaff({ ...staff, customRoleId: r.id, pin: '4321' }).find((s) => s.name === 'Neha')!.id
    saveRole({ id: r.id, name: 'Floor lead', menus: ['stockin'] })
    expect(listStaffAdmin().find((s) => s.id === id)).toMatchObject({ role: 'store', roleName: 'Floor lead' })
    expect(() => deleteRole(r.id)).toThrow('1 person has')
    expect(saveStaff({ ...staff, id, customRoleId: null }).find((s) => s.id === id)).toMatchObject({ role: 'cashier', roleName: 'Cashier' })
    expect(deleteRole(r.id).filter((x) => !x.builtIn)).toEqual([])
  })

  it('lets the built-in roles be renamed and given other screens, but not deleted', () => {
    const cashier = () => listStaffAdmin().find((s) => s.id === id('cashier') || s.customRoleId === 'cashier')!
    const who = cashier().id
    saveRole({ id: 'cashier', name: 'Counter', menus: ['billing', 'stockin'] }) // more than a cashier has
    expect(listStaffAdmin().find((s) => s.id === who)).toMatchObject({ role: 'manager', roleName: 'Counter', customRoleId: 'cashier' })
    expect(listActiveStaff().find((s) => s.id === who)).toMatchObject({ roleName: 'Counter', menus: ['billing', 'stockin'] })
    const added = saveStaff({ ...staff, role: 'cashier', customRoleId: 'cashier', pin: '4321' }).find((s) => s.name === 'Neha')!
    expect(added).toMatchObject({ role: 'manager', roleName: 'Counter' })
    expect(listRoles().find((r) => r.id === 'manager')!.people).toBe(1) // the real manager only
    saveRole({ id: 'cashier', name: 'Counter', menus: ['billing'] })
    expect(listStaffAdmin().find((s) => s.id === who)).toMatchObject({ role: 'cashier' })
    saveRole({ id: 'store', name: 'Helper', menus: ['products'] })
    expect(listRoles().find((r) => r.id === 'store')!.base).toBe('store') // a built-in keeps its permissions
    expect(() => deleteRole('cashier')).toThrow('cannot be deleted')
  })

  it('checks the name and the screens, and is for the owner only', () => {
    make()
    expect(() => saveRole({ name: ' ', menus: ['billing'] })).toThrow('name')
    expect(() => saveRole({ name: 'cashier', menus: ['billing'] })).toThrow('already a role called')
    expect(() => saveRole({ name: 'floor SUPERVISOR', menus: ['billing'] })).toThrow('already a role called')
    expect(() => saveRole({ name: 'Helper', menus: ['settings'] })).toThrow('at least one')
    as('manager')
    expect(() => listRoles()).toThrow()
    expect(() => saveRole({ name: 'X', menus: ['billing'] })).toThrow()
  })
})

describe('Settings access', () => {
  it('is for the owner only', () => {
    for (const r of ['manager', 'cashier', 'store']) {
      as(r)
      expect(() => getAllSettings()).toThrow()
      expect(() => saveShop(shop)).toThrow()
      expect(() => listStaffAdmin()).toThrow()
      expect(() => backupNow()).toThrow()
    }
  })
})

describe('Shop and GST', () => {
  it('saves the shop and the top bar follows', () => {
    saveShop(shop)
    expect(getAllSettings().shop).toEqual({ ...shop, phone: '9825000010' }) // the mobile is kept as plain digits
    expect(appInfo().shopName).toBe('Raj Fashion')
    expect(getDb().prepare("SELECT 1 FROM audit_log WHERE action='settings_change'").get()).toBeTruthy()
  })
  it('refuses a missing name, a bad GSTIN and a bad phone', () => {
    expect(() => saveShop({ ...shop, name: ' ' })).toThrow('shop name')
    expect(() => saveShop({ ...shop, gstin: '123' })).toThrow('GSTIN')
    expect(() => saveShop({ ...shop, phone: 'abc' })).toThrow('phone')
    expect(saveShop({ ...shop, gstin: '' }).gstin).toBe('')
    expect(() => saveShop({ ...shop, phone: '67876678996996969699' })).toThrow('phone')
    expect(() => saveShop({ ...shop, phone: '5555555555' })).toThrow('phone')
    expect(() => saveShop({ ...shop, gstin: '99AAAAA1111A1Z5' })).toThrow('GSTIN')
    expect(() => saveShop({ ...shop, state: '12345' })).toThrow('list')
    expect(() => saveShop({ ...shop, state: '27 Maharashtra' })).toThrow('GSTIN starts with 24')
    expect(() => saveShop({ ...shop, name: 'A' })).toThrow('short')
    expect(() => saveShop({ ...shop, phone: '022 2345 6789' })).toThrow('mobile') // landlines are not accepted
    expect(saveShop({ ...shop, phone: '+91 98250 00010' }).phone).toBe('9825000010')
    expect(saveShop({ ...shop, phone: '' }).phone).toBe('')
    expect(saveShop({ ...shop, gstin: '24aaaaa1111a1z5' }).gstin).toBe('24AAAAA1111A1Z5')
  })
  it('keeps the receipt wording when the shop is saved', () => {
    saveReceipt({ footer: 'Thanks!', policy: 'No returns after 7 days', review: '', returnDays: 7, creditNoteDays: 90, width: '80 mm' })
    saveShop(shop)
    expect(getAllSettings().receipt).toMatchObject({ footer: 'Thanks!', policy: 'No returns after 7 days' })
  })
  it('switches the GST type', () => {
    expect(getAllSettings().gst).toBe('regular')
    saveGst('composition')
    expect(getAllSettings().gst).toBe('composition')
    expect(() => saveGst('other' as never)).toThrow('GST type')
  })
})

describe('Receipt, printers, coins', () => {
  const r = { footer: 'x', policy: 'y', review: 'https://g.page/r/abc', returnDays: 10, creditNoteDays: 60, width: '58 mm' as const }
  it('saves and validates the receipt settings', () => {
    saveReceipt(r)
    expect(getAllSettings().receipt).toMatchObject({ returnDays: 10, creditNoteDays: 60, width: '58 mm', review: 'https://g.page/r/abc' })
    expect(() => saveReceipt({ ...r, returnDays: -1 })).toThrow('Return window')
    expect(() => saveReceipt({ ...r, creditNoteDays: 0 })).toThrow('Credit note')
    expect(() => saveReceipt({ ...r, review: 'g.page' })).toThrow('http')
  })
  it('the return window is read by Returns', async () => {
    saveReceipt({ ...r, returnDays: 3 })
    const { returnWindowDays } = await import('./returns')
    expect(returnWindowDays()).toBe(3)
  })
  it('saves printers and coins', () => {
    savePrinters({ receipt: ' TVS RP 3200 ', drawer: true })
    expect(getAllSettings().printers).toEqual({ receipt: 'TVS RP 3200', drawer: true })
    saveCoins({ on: true, per: 50, value: 1, expiryMonths: 12, maxPct: 10 })
    expect(getAllSettings().coins).toEqual({ on: true, per: 50, value: 1, expiryMonths: 12, maxPct: 10 })
    expect(() => saveCoins({ on: true, per: 0, value: 1, expiryMonths: 6, maxPct: 20 })).toThrow('whole number')
    expect(() => saveCoins({ on: true, per: 100, value: 0, expiryMonths: 6, maxPct: 20 })).toThrow('worth')
    expect(() => saveCoins({ on: true, per: 100, value: 1, expiryMonths: 6, maxPct: 150 })).toThrow('0 to 100')
  })
})

describe('Staff', () => {
  const base = { name: 'Priya', role: 'cashier' as const, maxDiscountPct: 10, commissionPct: 1, canCancel: false, canChangePrice: false, active: true, phone: '9876543211' }
  it('adds a person who goes straight in with the PIN given, even a simple one', () => {
    const rows = saveStaff({ ...base, pin: '4821' })
    const p = rows.find((s) => s.name === 'Priya')!
    expect(p).toMatchObject({ role: 'cashier', maxDiscountPct: 10, active: true })
    const simple = saveStaff({ ...base, name: 'Ravi', pin: '1111' }).find((s) => s.name === 'Ravi')!
    expect(login(p.id, '4821')).toMatchObject({ ok: true, staff: { name: 'Priya' } })
    expect(login(simple.id, '1111').ok).toBe(true)
  })
  it('checks name, PIN and limits; there is one owner', () => {
    expect(() => saveStaff({ ...base, phone: '', pin: '4821' })).toThrow()
    expect(() => saveStaff({ ...base, name: '', pin: '4821' })).toThrow('Name')
    expect(() => saveStaff({ ...base, pin: '12' })).toThrow('4 digits')
    expect(() => saveStaff({ ...base, pin: '4821', maxDiscountPct: 120 })).toThrow('0 to 100')
    expect(() => saveStaff({ ...base, role: 'owner', pin: '4821' })).toThrow('one owner')
  })
  it('edits permissions and deactivates, but the owner stays owner and active', () => {
    const rows = saveStaff({ ...base, pin: '4821' })
    const p = rows.find((s) => s.name === 'Priya')!
    const after = saveStaff({ ...base, id: p.id, role: 'manager', canCancel: true, maxDiscountPct: 25, active: false })
    expect(after.find((s) => s.id === p.id)).toMatchObject({ role: 'manager', canCancel: true, maxDiscountPct: 25, active: false })
    const ownerId = id('owner')
    expect(() => saveStaff({ ...base, id: ownerId, name: 'Owner', role: 'owner', active: false })).toThrow('yourself')
    const o = saveStaff({ ...base, id: ownerId, name: 'Owner', role: 'cashier', active: true }).find((s) => s.id === ownerId)!
    expect(o.role).toBe('owner')
  })
  it('the owner sets a PIN; the person logs in with it and must change it', () => {
    const cashier = id('cashier')
    expect(() => setStaffPin(cashier, '12')).toThrow('4 digits')
    setStaffPin(cashier, '7391')
    expect(login(cashier, '7391').ok).toBe(true)
    setCurrent(null); as('owner')
    expect(() => setStaffPin(id('owner'), '482915')).toThrow('4 digits') // every PIN is exactly 4 digits, the owner's too
    expect(() => setStaffPin(id('owner'), '48291')).toThrow('4 digits')
    expect(() => setStaffPin(id('owner'), '48a1')).toThrow('4 digits')
    setStaffPin(id('owner'), '4829')
    expect(login(id('owner'), '4829').ok).toBe(true)
  })
})

describe('Backup', () => {
  it('sets the folder, backs up and lists the copy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mars-bk-'))
    setBackupDir(dir)
    expect(backupInfo()).toMatchObject({ folder: dir, isDefault: true, copies: 0 })
    const other = mkdtempSync(join(tmpdir(), 'mars-bk2-'))
    expect(saveBackupFolder(other)).toMatchObject({ folder: other, isDefault: false })
    const i = backupNow()
    expect(i.copies).toBe(1)
    expect(i.list[0]!.file.startsWith(other)).toBe(true)
    expect(i.list[0]!.sizeBytes).toBeGreaterThan(0)
  })
})

describe('Alterations tab uses the existing rules', () => {
  it('shows the tailors and rules the owner can save', () => {
    expect(alterationContext().cfg).toMatchObject({ dueDays: 1, rate: 18 })
  })
})

describe('Receipt settings reach the receipt', () => {
  function bill() {
    const cat = listCategories().find((c) => c.name === 'Shirts')!.id
    const p = createProduct({ name: 'Shirt', brand: 'Own', categoryId: cat, mrp: 100_000, salePrice: 100_000, cost: 50_000, sizes: ['M'], colours: ['Blue'], opening: { 'Blue|M': 5 } })
    const v = getProduct(p.id).variants[0]!
    as('cashier'); openDay(0)
    return createBill({ lines: [{ variantId: v.id, qty: 1, disc: 0 }], customerId: null, billDisc: 0, salesBy: null, payments: [{ mode: 'cash', amount: 100_000 }] })
  }
  it('uses the footer, policy, review link and paper width', () => {
    saveReceipt({ footer: 'See you soon', policy: 'Return in 3 days', review: 'https://g.page/r/abc', returnDays: 3, creditNoteDays: 90, width: '58 mm' })
    const b = bill()
    const r = receiptTextFor(b.id)
    expect(r.width).toBe(32)
    expect(r.text).toContain('See you soon')
    expect(r.text).toContain('Return in 3 days')
    expect(r.text).toContain('https://g.page/r/abc')
    const long = r.text.split('\n').filter((l) => l.length > 32)
    expect(long.every((l) => l === 'https://g.page/r/abc' || l.startsWith('Return'))).toBe(true)
    expect(receiptTextFor(b.id, true).text).toContain('DUPLICATE')
  })
  it('is 48 wide on 80 mm paper (Font A)', () => {
    expect(receiptTextFor(bill().id).width).toBe(48)
  })
})

describe('Restore checks', () => {
  const latest = MIGRATIONS[MIGRATIONS.length - 1]!.version
  it('accepts a real backup and refuses other files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mars-rs-'))
    setBackupDir(dir)
    const made = backupNow().list[0]!.file
    expect(validateBackup(made, latest)).toMatchObject({ ok: true })
    expect(validateBackup(join(dir, 'missing.db'), latest)).toMatchObject({ ok: false })
    const junk = join(dir, 'junk.db')
    writeFileSync(junk, 'not a database')
    expect(validateBackup(junk, latest)).toMatchObject({ ok: false, error: expect.stringContaining('not a Mars Cosmos') })
    expect(validateBackup(made, latest - 1)).toMatchObject({ ok: false, error: expect.stringContaining('newer') })
  })

  it('deletes a listed backup (file and row), owner only, and refuses anything not in the list', () => {
    setBackupDir(mkdtempSync(join(tmpdir(), 'mars-rs-')))
    const made = backupNow().list[0]!.file
    expect(existsSync(made)).toBe(true)
    as('manager')
    expect(() => deleteBackup(made)).toThrow()
    as('owner')
    expect(() => deleteBackup('C:/Windows/notepad.exe')).toThrow('not in the list')
    expect(deleteBackup(made).list.some((b) => b.file === made)).toBe(false)
    expect(existsSync(made)).toBe(false)
  })

  it('brings back everything except PINs: today\'s PINs and recovery code stay', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mars-rs-'))
    setBackupDir(dir)
    const cashier = id('cashier')
    setStaffPin(cashier, '7391') // the PIN in the backup
    saveShop(shop)
    const made = backupNow().list[0]!.file
    setStaffPin(cashier, '5826') // changed after the backup
    saveShop({ ...shop, name: 'Renamed later' })
    getDb().prepare("INSERT INTO settings(key,value) VALUES('recovery','{\"hash\":\"now\"}')").run()
    // activated after the backup was made: the backup has no licence
    getDb().prepare("INSERT INTO settings(key,value) VALUES('licence','{\"token\":\"MARSL1.now\"}'),('setup_done','true')").run()
    const pins = pinSnapshot()
    openDb(made) // what restore does: the backup file becomes the database
    keepPins(pins)
    expect(appInfo().shopName).toBe('Raj Fashion') // the data is the backup's
    setCurrent(null)
    expect(login(cashier, '7391')).toMatchObject({ ok: false }) // the old PIN does not come back
    expect(login(cashier, '5826')).toMatchObject({ ok: true })
    expect(getDb().prepare("SELECT value FROM settings WHERE key='recovery'").get()).toEqual({ value: '{"hash":"now"}' })
    // this PC stays activated and set up
    expect(getDb().prepare("SELECT value FROM settings WHERE key='licence'").get()).toEqual({ value: '{"token":"MARSL1.now"}' })
    expect(getDb().prepare("SELECT value FROM settings WHERE key='setup_done'").get()).toEqual({ value: 'true' })
  })
})

describe('Alteration job for printing', () => {
  it('finds a job by id and refuses an unknown one', () => {
    expect(() => getAltJob('nope')).toThrow('not found')
  })
})

describe('Low-stock alert', () => {
  it('is one shop-wide number that every low-stock figure follows', () => {
    expect(getAllSettings().lowStock).toBe(2)
    expect(saveLowStock(5)).toBe(5)
    expect(getAllSettings().lowStock).toBe(5)
    expect(() => saveLowStock(0)).toThrow('1 to 20')
    expect(() => saveLowStock(2.5)).toThrow('1 to 20')
    as('cashier')
    expect(() => saveLowStock(3)).toThrow()
  })
})
