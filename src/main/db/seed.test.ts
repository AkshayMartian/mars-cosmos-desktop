import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { closeDb, getDb, openDb } from './index'
import { addSampleTeam } from './seed'

const staff = () => getDb().prepare('SELECT name,role FROM staff ORDER BY rowid').all()
let dir = ''
afterEach(() => { closeDb(); if (dir) rmSync(dir, { recursive: true, force: true }); dir = '' })

describe('first staff profiles', () => {
  it('a new shop has only the owner', () => {
    openDb(':memory:')
    expect(staff()).toEqual([{ name: 'Owner', role: 'owner' }])
  })

  it('removes the unused sample team that earlier versions created, keeps anyone used or changed, and checks only once', () => {
    dir = mkdtempSync(join(tmpdir(), 'mars-seed-'))
    const file = join(dir, 'shop.db')
    openDb(file); closeDb()
    // an older database: the sample team, the cashier has logged in, the store staff was renamed
    const old = new Database(file)
    old.prepare("DELETE FROM settings WHERE key='sample_team_checked'").run()
    addSampleTeam(old)
    const id = (role: string) => (old.prepare('SELECT id FROM staff WHERE role=?').get(role) as { id: string }).id
    old.prepare("INSERT INTO audit_log (at,staff_id,action) VALUES ('2026-01-01',?,'login')").run(id('cashier'))
    old.prepare("UPDATE staff SET name='Ravi' WHERE role='store'").run()
    old.close()

    openDb(file)
    expect(staff()).toEqual([{ name: 'Owner', role: 'owner' }, { name: 'Cashier', role: 'cashier' }, { name: 'Ravi', role: 'store' }])
    closeDb()

    // later: a manager named "Manager" added by the owner is not removed
    const later = new Database(file); addSampleTeam(later); later.close()
    openDb(file)
    expect(staff().filter((s: any) => s.role === 'manager')).toHaveLength(1)
  })
})
