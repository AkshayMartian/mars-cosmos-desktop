import { mkdtempSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb, openDb } from './db'
import { adoptFileEntries, initErrorLog, logError, markUploaded, pendingUpload, readEntries, reportText, scrub, summary } from './errorLog'

let dir = ''
beforeEach(() => { openDb(':memory:', { sampleTeam: true }); dir = mkdtempSync(join(tmpdir(), 'mars-log-')); initErrorLog(dir, '1.2.3') })

describe('error log', () => {
  it('stores one row per problem in the shop database, with a short code, the version and where it happened', () => {
    const { code, entry } = logError('ipc', 'cat:create', new TypeError('x is undefined'))
    expect(code).toMatch(/^E-[0-9A-F]{4}$/)
    expect(entry).toMatchObject({ source: 'ipc', where: 'cat:create', message: 'x is undefined', version: '1.2.3', code })
    expect(getDb().prepare('SELECT place,uploaded FROM error_log').all()).toEqual([{ place: 'cat:create', uploaded: 0 }])
    expect(summary()).toMatchObject({ count: 1, folder: dir })
  })

  it('gives the same problem the same code and fingerprint, and a different problem another', () => {
    const a = logError('ipc', 'a:b', new TypeError('boom'))
    const b = logError('ipc', 'a:b', new TypeError('boom'))
    const c = logError('ipc', 'a:b', new TypeError('other'))
    expect(a.code).toBe(b.code)
    expect(a.code).not.toBe(c.code)
  })

  it('stops after 5 of the same problem in one run, so a loop cannot fill the disk', () => {
    for (let i = 0; i < 50; i++) logError('renderer', 'Billing', new Error('again'))
    expect(readEntries()).toHaveLength(5)
  })

  it('keeps personal details out: mobiles, e-mail addresses and the Windows user name', () => {
    expect(scrub('Rahul 9876543210 rahul@shop.in failed')).toBe('Rahul [number] [email] failed')
    expect(scrub('C:\\Users\\Rahul\\AppData\\x.js')).toBe('C:\\Users\\~\\AppData\\x.js')
    logError('main', 'm', new Error('call 98765 43210 now'))
    expect(readEntries()[0]!.message).toBe('call [number] now')
  })

  it('remembers what was sent to MARS, so a row is sent once', () => {
    logError('ipc', 'a', new Error('1')); logError('ipc', 'b', new Error('2')); logError('ipc', 'c', new Error('3'))
    const all = pendingUpload()
    expect(all.map((e) => e.where)).toEqual(['a', 'b', 'c'])
    markUploaded(all[1]!.seq)
    expect(pendingUpload().map((e) => e.where)).toEqual(['c'])
    logError('ipc', 'd', new Error('4'))
    expect(pendingUpload().map((e) => e.where)).toEqual(['c', 'd'])
    expect(readEntries()).toHaveLength(4) // sent rows stay in the log
  })

  it('never throws, even with something that is not an Error', () => {
    expect(() => logError('main', 'x', 'just text')).not.toThrow()
    expect(() => logError('main', 'x', null)).not.toThrow()
    expect(readEntries().map((e) => e.message)).toEqual(['just text', 'Unknown error'])
  })

  it('when the database is not usable the entry goes to a file, and moves into the table when the database is back', () => {
    closeDb()
    expect(() => logError('crash', 'main', new Error('before the database'))).not.toThrow()
    expect(existsSync(join(dir, 'errors-fallback.jsonl'))).toBe(true)
    expect(readFileSync(join(dir, 'errors-fallback.jsonl'), 'utf8')).toContain('before the database')
    openDb(':memory:', { sampleTeam: true })
    adoptFileEntries()
    expect(readEntries().map((e) => e.message)).toEqual(['before the database'])
    expect(existsSync(join(dir, 'errors-fallback.jsonl'))).toBe(false)
    adoptFileEntries() // nothing left, nothing doubled
    expect(readEntries()).toHaveLength(1)
  })

  it('removes entries older than 14 days when the app starts, and keeps newer ones', () => {
    logError('ipc', 'new', new Error('new'))
    getDb().prepare("INSERT INTO error_log (seq,id,code,at,source,place,message,stack,version,fingerprint) VALUES (1,'o1','E-0000',?, 'ipc','old','old','', '1','f')").run(new Date(Date.now() - 20 * 86_400_000).toISOString())
    writeFileSync(join(dir, 'notes.txt'), 'keep')
    adoptFileEntries()
    expect(readEntries().map((e) => e.where)).toEqual(['new'])
    expect(existsSync(join(dir, 'notes.txt'))).toBe(true)
  })

  it('makes a report a shop can send: header, then every entry', () => {
    logError('crash', 'window', new Error('The window stopped: crashed'))
    const t = reportText({ Version: '1.2.3' })
    expect(t).toContain('MARS Cosmos error report')
    expect(t).toContain('Version: 1.2.3')
    expect(t).toContain('Entries: 1')
    expect(t).toContain('The window stopped: crashed')
  })
})
