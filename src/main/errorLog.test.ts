import { mkdtempSync, existsSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { closeDb, getDb, openDb } from './db'
import { unlockText } from './logCrypt'
import { adoptOldEntries, initErrorLog, logError, markUploaded, pendingUpload, readEntries, reportText, scrub, summary } from './errorLog'

let dir = ''
beforeEach(() => { openDb(':memory:', { sampleTeam: true }); dir = mkdtempSync(join(tmpdir(), 'mars-log-')); initErrorLog(dir, '1.2.3') })

describe('error log', () => {
  it('writes each problem to a locked file on this PC, with a short code, the version and where it happened, and not to the database', () => {
    const { code, entry } = logError('ipc', 'cat:create', new TypeError('x is undefined'))
    expect(code).toMatch(/^E-[0-9A-F]{4}$/)
    expect(entry).toMatchObject({ source: 'ipc', where: 'cat:create', message: 'x is undefined', version: '1.2.3', code })
    const files = readdirSync(dir).filter((f) => f.endsWith('.marslog'))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^\d{8}-\d{6}\.marslog$/) // named by the time the app started
    const text = readFileSync(join(dir, files[0]!), 'utf8')
    expect(text.startsWith('MARSLOG1:')).toBe(true)
    expect(text).not.toContain('x is undefined') // locked, not readable as plain text
    expect(unlockText(text.trim(), 'MarsTechnolabs')).toContain('x is undefined')
    expect(() => unlockText(text.trim(), 'MarsTechnolab')).toThrow('Wrong password') // the password has the s at the end
    expect(() => unlockText(text.trim(), 'wrong')).toThrow('Wrong password')
    expect((getDb().prepare('SELECT COUNT(*) AS n FROM error_log').get() as { n: number }).n).toBe(0) // nothing in the shop database
    expect(readEntries()[0]).toMatchObject({ where: 'cat:create', message: 'x is undefined' })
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

  it('needs no database at all: it works with the database closed', () => {
    closeDb()
    expect(() => logError('crash', 'main', new Error('before the database'))).not.toThrow()
    expect(readEntries().map((e) => e.message)).toEqual(['before the database'])
  })

  it('remembers what was sent in a small file, so it is still known after a restart', () => {
    logError('ipc', 'a', new Error('1')); logError('ipc', 'b', new Error('2'))
    markUploaded(pendingUpload()[0]!.seq)
    expect(existsSync(join(dir, 'sent.json'))).toBe(true)
    initErrorLog(dir, '1.2.3') // as after a restart
    expect(pendingUpload().map((e) => e.where)).toEqual(['b'])
  })

  it('moves what earlier versions kept in the database table into the files, and empties the table', () => {
    const at = new Date().toISOString()
    getDb().prepare("INSERT INTO error_log (seq,id,code,at,source,place,message,stack,version,fingerprint,uploaded) VALUES (5,'o1','E-0001',?, 'ipc','old:place','old message','', '1','f1',1)").run(at)
    getDb().prepare("INSERT INTO error_log (seq,id,code,at,source,place,message,stack,version,fingerprint,uploaded) VALUES (6,'o2','E-0002',?, 'ipc','new:place','newer message','', '1','f2',0)").run(at)
    adoptOldEntries()
    expect(readEntries().map((e) => e.message)).toEqual(['old message', 'newer message'])
    expect((getDb().prepare('SELECT COUNT(*) AS n FROM error_log').get() as { n: number }).n).toBe(0)
    expect(pendingUpload().map((e) => e.message)).toEqual(['newer message']) // the one already sent is not sent again
    adoptOldEntries() // nothing left, nothing doubled
    expect(readEntries()).toHaveLength(2)
  })

  it('adopts the plain day files of the first version, and deletes files older than 14 days', () => {
    writeFileSync(join(dir, 'errors-fallback.jsonl'), JSON.stringify({ seq: 9, id: 'p1', code: 'E-0009', at: new Date().toISOString(), source: 'main', where: 'plain', message: 'plain file', stack: '', version: '1', fingerprint: 'f' }) + '\n')
    const oldFile = join(dir, '20250101-000000.marslog')
    writeFileSync(oldFile, 'x\n')
    const t = new Date(Date.now() - 20 * 86_400_000); utimesSync(oldFile, t, t)
    writeFileSync(join(dir, 'notes.txt'), 'keep')
    adoptOldEntries()
    expect(readEntries().map((e) => e.message)).toEqual(['plain file'])
    expect(existsSync(join(dir, 'errors-fallback.jsonl'))).toBe(false)
    expect(existsSync(oldFile)).toBe(false)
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
