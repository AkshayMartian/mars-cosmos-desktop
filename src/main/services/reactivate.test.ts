import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getDb, openDb } from '../db'
import { deactivateIfReinstalled, REACTIVATE_FLAG } from './licence'

describe('reinstall', () => {
  it('forgets only the activation, once', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mars-react-'))
    openDb(join(dir, 'shop.db'))
    const add = () => getDb().prepare("INSERT INTO settings (key,value) VALUES ('licence','{}')").run()
    const has = () => !!getDb().prepare("SELECT 1 FROM settings WHERE key='licence'").get()
    add()
    expect(deactivateIfReinstalled(dir)).toBe(false) // an update or normal start
    expect(has()).toBe(true)
    writeFileSync(join(dir, REACTIVATE_FLAG), '')
    expect(deactivateIfReinstalled(dir)).toBe(true)
    expect(has()).toBe(false)
    expect(existsSync(join(dir, REACTIVATE_FLAG))).toBe(false)
    expect(getDb().prepare('SELECT COUNT(*) AS n FROM staff').get()).toEqual({ n: 1 })
  })
})
