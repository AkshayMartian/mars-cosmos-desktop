import type Database from 'better-sqlite3'
import { randomUUID } from 'node:crypto'
import { garmentFor } from '@shared/garments'
import { hashPin } from '../services/pin'

/**
 * TEMPORARY while developing: default PINs work as-is. Before go-live set this to true so
 * every staff member must choose their own PIN at first login (the flow is built and tested).
 */
const FORCE_PIN_CHANGE = false

/** The sample team that earlier versions created on first run (name, role, default PIN). New shops start with the owner only. */
const SAMPLE_TEAM = [['Manager', 'manager', '2222', 30, 1, 1, 1], ['Cashier', 'cashier', '3333', 10, 1, 0, 0], ['Store staff', 'store', '4444', 0, 1, 0, 0]] as const

/** First run only: the owner's profile and default categories. No other staff (the owner adds the team) and no demo bills. */
export function seedIfEmpty(db: Database.Database): void {
  const has = db.prepare('SELECT COUNT(*) AS n FROM staff').get() as { n: number }
  if (has.n > 0) return

  const staff = db.prepare(
    `INSERT INTO staff (id,name,role,pin_hash,must_change_pin,max_discount_pct,commission_pct,can_cancel,can_change_price)
     VALUES (?,?,?,?,${FORCE_PIN_CHANGE ? 1 : 0},?,?,?,?)`
  )
  const cat0 = db.prepare('INSERT INTO categories (id,name,hsn,gst_mode,gst_rate,is_service,icon) VALUES (?,?,?,?,?,?,?)')
  const cat = { run: (id: string, name: string | undefined, hsn: string | undefined, mode: string, rate: number, service: number) => cat0.run(id, name, hsn, mode, rate, service, service ? '' : garmentFor(name ?? '')) }

  db.transaction(() => {
    staff.run(randomUUID(), 'Owner', 'owner', hashPin('1111'), 100, 0, 1, 1)

    for (const [name, hsn] of [['Shirts', '6205'], ['Trousers', '6203'], ['Jeans', '6203'], ['T-Shirts', '6109']])
      cat.run(randomUUID(), name, hsn, 'auto', 0, 0)
    for (const [name, hsn] of [['Belts', '4203'], ['Watches', '9102'], ['Goggles', '9004'], ['Wallets', '4202']])
      cat.run(randomUUID(), name, hsn, 'fixed', 18, 0)
    cat.run(randomUUID(), 'Alteration service', 'SAC (ask CA)', 'fixed', 18, 1)

    const set = db.prepare('INSERT INTO settings (key,value) VALUES (?,?)')
    set.run('gst_scheme', JSON.stringify('regular'))
    set.run('coins', JSON.stringify({ on: false, per: 100, value: 1, expiryMonths: 6, maxPct: 20 }))
    set.run('receipt', JSON.stringify({ returnDays: 7, creditNoteDays: 90, width: '80 mm' }))
    set.run('security', JSON.stringify({ idleMinutes: 10 }))
    set.run('sample_team_checked', 'true') // a new shop never had the old sample team (removeUnusedSampleTeam)
  })()
}

/** Tests only: adds the sample Manager, Cashier and Store staff (PINs 2222, 3333, 4444). */
export function addSampleTeam(db: Database.Database): void {
  const staff = db.prepare('INSERT INTO staff (id,name,role,pin_hash,must_change_pin,max_discount_pct,commission_pct,can_cancel,can_change_price) VALUES (?,?,?,?,0,?,?,?,?)')
  db.transaction(() => { for (const [name, role, pin, ...rest] of SAMPLE_TEAM) staff.run(randomUUID(), name, role, hashPin(pin), ...rest) })()
}

/**
 * Once per database: removes the sample Manager, Cashier and Store staff that earlier versions created, when they were never used
 * (same name and role, never logged in or edited, nothing recorded against them), so the login shows only the owner until the owner
 * adds the team. Anyone who was used or changed stays.
 */
export function removeUnusedSampleTeam(db: Database.Database): void {
  if (db.prepare("SELECT 1 FROM settings WHERE key='sample_team_checked'").get()) return
  const find = db.prepare('SELECT id FROM staff WHERE name=? AND role=?')
  const used = db.prepare("SELECT 1 FROM audit_log WHERE staff_id=? OR details LIKE '%' || ? || '%' LIMIT 1")
  const del = db.prepare('DELETE FROM staff WHERE id=?')
  db.transaction(() => {
    for (const [name, role] of SAMPLE_TEAM) {
      for (const { id } of find.all(name, role) as { id: string }[]) {
        if (used.get(id, id)) continue
        try { del.run(id) } catch { /* referenced by a bill, a stock entry, ...: keep */ }
      }
    }
    db.prepare("INSERT INTO settings (key,value) VALUES ('sample_team_checked','true')").run()
  })()
}
