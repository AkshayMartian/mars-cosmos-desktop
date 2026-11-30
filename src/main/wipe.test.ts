import Database from 'better-sqlite3'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isWipeRequest, wipeShopData, WIPE_FLAG } from './wipe'

const tmp = () => mkdtempSync(join(tmpdir(), 'mars-wipe-'))

describe('delete all shop data (uninstaller)', () => {
  it('runs only with the flag and the uninstaller environment together', () => {
    expect(isWipeRequest(['app.exe', WIPE_FLAG], { MARS_UNINSTALL_WIPE: '1' })).toBe(true)
    expect(isWipeRequest(['app.exe', WIPE_FLAG], {})).toBe(false)
    expect(isWipeRequest(['app.exe'], { MARS_UNINSTALL_WIPE: '1' })).toBe(false)
  })

  it('deletes the database at the path in config.json and the backup files it lists', () => {
    const userData = tmp()
    const elsewhere = tmp()
    const db = join(elsewhere, 'Mars-Cosmos.db')
    writeFileSync(join(userData, 'config.json'), JSON.stringify({ dbPath: db }))
    const usb = tmp()
    const b1 = join(usb, 'b1.db')
    const handMade = join(usb, 'my-own-copy.db')
    writeFileSync(b1, 'x'); writeFileSync(handMade, 'x')
    const d = new Database(db)
    d.exec('CREATE TABLE backups (id INTEGER PRIMARY KEY, file TEXT)')
    d.prepare('INSERT INTO backups (file) VALUES (?), (?)').run(b1, join(usb, 'already-gone.db'))
    d.close()

    const r = wipeShopData(userData)
    expect(r).toEqual({ db, backups: 1 })
    expect(existsSync(db)).toBe(false)
    expect(existsSync(b1)).toBe(false)
    expect(existsSync(handMade)).toBe(true) // not made by the app: kept
  })

  it('does nothing harmful when there is no database', () => {
    const userData = tmp()
    expect(wipeShopData(userData)).toEqual({ db: join(userData, 'mars-pos.db'), backups: 0 })
  })
})
