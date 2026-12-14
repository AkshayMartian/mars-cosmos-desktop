import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { lockText } from './logCrypt'
import { openLogFile } from './logViewer'

const dir = mkdtempSync(join(tmpdir(), 'mars-view-'))
const entry = (m: string) => JSON.stringify({ seq: 1, id: 'a', code: 'E-1234', at: '2026-12-14T10:00:00.000Z', source: 'ipc', where: 'cat:create', message: m, stack: 'at x', version: '1.0.0', fingerprint: 'f' })

describe('opening a locked log file', () => {
  it('a run file: asks for the password, then shows every entry', () => {
    const f = join(dir, '20261214-100000.marslog')
    writeFileSync(f, lockText(entry('first')) + '\n' + lockText(entry('second')) + '\n')
    expect(() => openLogFile(f, 'wrong')).toThrow('Wrong password')
    expect(() => openLogFile(f, 'MarsTechnolab')).toThrow('Wrong password') // the password ends with an s
    const t = openLogFile(f, 'MarsTechnolabs')
    expect(t).toContain('Entries: 2')
    expect(t).toContain('E-1234 ipc cat:create v1.0.0')
    expect(t).toContain('first'); expect(t).toContain('second')
  })

  it('a saved report: the text as it is', () => {
    const f = join(dir, 'mars-error-report-20261214-100000.marslog')
    writeFileSync(f, lockText('MARS Cosmos error report\nEntries: 0\n'))
    expect(openLogFile(f, 'MarsTechnolabs')).toBe('MARS Cosmos error report\nEntries: 0\n')
  })

  it('refuses other files and empty ones with a plain message', () => {
    expect(() => openLogFile(join(dir, 'x.txt'), 'MarsTechnolabs')).toThrow('.marslog')
    const e = join(dir, 'empty.marslog'); writeFileSync(e, '')
    expect(() => openLogFile(e, 'MarsTechnolabs')).toThrow('empty')
    expect(() => openLogFile(join(dir, 'missing.marslog'), 'MarsTechnolabs')).toThrow('could not be read')
  })
})
