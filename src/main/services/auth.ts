import { getDb } from '../db'
import type { LoginResult, MenuId, StaffPublic } from '@shared/types'
import { verifyPin } from './pin'
import { setCurrent } from './session'

interface StaffRow {
  id: string; name: string; role: StaffPublic['role']; pin_hash: string
  must_change_pin: number; failed_attempts: number; locked_until: number
}

const MAX_FAILS = 5
const LOCK_MS = 60_000

type PublicRow = { id: string; name: string; role: StaffPublic['role']; roleName: string | null; menus: string | null }
const PUBLIC_SQL = `SELECT s.id,s.name,s.role,r.name AS roleName,r.menus FROM staff s
  LEFT JOIN roles r ON r.id=COALESCE(s.custom_role_id,s.role) AND s.role<>'owner'`
const toPublic = (r: PublicRow): StaffPublic => ({
  id: r.id, name: r.name, role: r.role,
  ...(r.roleName && r.menus ? { roleName: r.roleName, menus: JSON.parse(r.menus) as MenuId[] } : {})
})

export function listActiveStaff(): StaffPublic[] {
  return (getDb().prepare(`${PUBLIC_SQL} WHERE s.active=1 ORDER BY s.rowid`).all() as PublicRow[]).map(toPublic)
}

export function login(staffId: string, pin: string): LoginResult {
  const db = getDb()
  const s = db.prepare('SELECT * FROM staff WHERE id=? AND active=1').get(staffId) as StaffRow | undefined
  if (!s) return { ok: false, error: 'Unknown staff member.' }

  const now = Date.now()
  if (s.locked_until > now) return { ok: false, error: 'Too many wrong PINs.', lockedFor: Math.ceil((s.locked_until - now) / 1000) }

  if (!verifyPin(pin, s.pin_hash)) {
    const fails = s.failed_attempts + 1
    const lock = fails >= MAX_FAILS
    db.prepare('UPDATE staff SET failed_attempts=?, locked_until=? WHERE id=?').run(lock ? 0 : fails, lock ? now + LOCK_MS : 0, s.id)
    audit(s.id, 'login_failed')
    return lock
      ? { ok: false, error: '5 wrong PINs. Locked for 1 minute.', lockedFor: 60 }
      : { ok: false, error: `Wrong PIN (${MAX_FAILS - fails} ${MAX_FAILS - fails === 1 ? 'try' : 'tries'} left).` }
  }

  db.prepare('UPDATE staff SET failed_attempts=0, locked_until=0 WHERE id=?').run(s.id)
  audit(s.id, 'login')
  setCurrent(s.id)
  return { ok: true, staff: toPublic(db.prepare(`${PUBLIC_SQL} WHERE s.id=?`).get(s.id) as PublicRow) }
}

export function logout(): void {
  setCurrent(null)
}

export function audit(staffId: string | null, action: string, details?: unknown): void {
  getDb()
    .prepare('INSERT INTO audit_log (at,staff_id,action,details) VALUES (?,?,?,?)')
    .run(new Date().toISOString(), staffId, action, details === undefined ? null : JSON.stringify(details))
}
