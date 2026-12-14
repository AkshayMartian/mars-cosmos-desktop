import { mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { initErrorLog, logError, markUploaded, pendingUpload, readEntries, reportText, scrub, summary } from './errorLog'

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mars-log-')); initErrorLog(dir, '1.2.3') })

describe('error log', () => {
  it('writes one entry per problem, with a short code, the version and where it happened', () => {
    const { code, entry } = logError('ipc', 'cat:create', new TypeError('x is undefined'))
    expect(code).toMatch(/^E-[0-9A-F]{4}$/)
    expect(entry).toMatchObject({ source: 'ipc', where: 'cat:create', message: 'x is undefined', version: '1.2.3', code })
    expect(readEntries()).toHaveLength(1)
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

  it('remembers how far the upload has got, so an entry is sent once', () => {
    logError('ipc', 'a', new Error('1')); logError('ipc', 'b', new Error('2')); logError('ipc', 'c', new Error('3'))
    const all = pendingUpload()
    expect(all.map((e) => e.where)).toEqual(['a', 'b', 'c'])
    markUploaded(all[1]!.seq)
    expect(pendingUpload().map((e) => e.where)).toEqual(['c'])
    logError('ipc', 'd', new Error('4'))
    expect(pendingUpload().map((e) => e.where)).toEqual(['c', 'd'])
  })

  it('never throws, even before it is set up or with something that is not an Error', () => {
    expect(() => logError('main', 'x', 'just text')).not.toThrow()
    expect(() => logError('main', 'x', null)).not.toThrow()
    expect(readEntries().map((e) => e.message)).toEqual(['just text', 'Unknown error'])
  })

  it('removes files older than 14 days when the app starts, and ignores other files', () => {
    const old = join(dir, 'errors-2020-01-01.jsonl')
    writeFileSync(old, '{}\n'); writeFileSync(join(dir, 'notes.txt'), 'keep')
    const t = new Date(Date.now() - 20 * 86_400_000)
    utimesSync(old, t, t)
    initErrorLog(dir, '1.2.3')
    expect(readdirSync(dir)).toEqual(['notes.txt'])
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
