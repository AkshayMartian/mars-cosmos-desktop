import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { getDb } from './db'
import { isLocked, lockText, unlockOwn } from './logCrypt'

/**
 * The error log: what went wrong on this PC. It is kept in locked files in the logs folder, one per run, named by the time the app
 * started (20261214-153045.marslog, kept 14 days), and NOT in the shop's database. When a backup finishes, an online shop's
 * new entries are uploaded to MARS (services/errorSync.ts), where the admin portal shows them per shop. An offline shop's owner
 * saves a report instead (Settings → Help).
 * No personal data is written: mobile numbers, e-mail addresses and the Windows user name are removed from the text.
 */

export type ErrorSource = 'ipc' | 'main' | 'renderer' | 'crash'

export interface ErrorEntry {
  /** increases with every entry, also across restarts: the upload marks how far it has got with it */
  seq: number
  id: string
  /** the short code a shop can read out: E-4F2A */
  code: string
  at: string
  source: ErrorSource
  /** the call or screen it happened in, e.g. cat:create or #billing */
  where: string
  message: string
  stack: string
  version: string
  /** the same problem again gets the same fingerprint */
  fingerprint: string
}

const KEEP_DAYS = 14
const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_PER_FINGERPRINT = 5 // per run: a loop does not fill the disk
const MAX_TEXT = 4000

let dir = ''
let version = ''
let last = 0
const seen = new Map<string, number>()

/** Call first thing at start (before the database is opened): the folder for the fallback file and the app version. */
export function initErrorLog(folder: string, appVersion: string): void {
  dir = folder
  version = appVersion
  seen.clear()
  mkdirSync(dir, { recursive: true })
}

export const logFolder = (): string => dir

/** Something to do after a new entry has been written (the upload to MARS is planned then). Set once at start. */
let onNewEntry: (() => void) | null = null
export const setOnNewEntry = (f: (() => void) | null): void => { onNewEntry = f }

/** Takes personal details out of a text: 10-digit numbers (mobiles), e-mail addresses, the Windows user name in paths. */
export function scrub(text: string): string {
  return String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/(?<![\w.])\+?\d[\d\s-]{8,}\d(?![\w])/g, '[number]')
    .replace(/([A-Za-z]:\\Users\\)[^\\\s]+/gi, '$1~')
    .replace(/(\/(?:Users|home)\/)[^/\s]+/g, '$1~')
    .slice(0, MAX_TEXT)
}

/** The file for this run, named by the time the app started (20261214-153045.marslog); each line in it is locked with the password. */
const stamp = (d = new Date()): string => { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}` }
export { stamp as fileStamp }
const runStamp = stamp()
const runFile = (): string => join(dir, `${runStamp}.marslog`)

const FILE_RE = /^(errors-)?\d{8}-\d{6}\.marslog$/ // 20261214-153045.marslog (an "errors-" in front is read too)
const SENT_FILE = 'sent.json'

const parse = (line: string): ErrorEntry | null => {
  try { return JSON.parse(isLocked(line) ? unlockOwn(line) : line) as ErrorEntry } catch { return null } // a half-written line
}

/** Writes one entry to this run's file. Never throws. */
function writeEntry(e: ErrorEntry): void {
  try {
    if (!dir) return
    mkdirSync(dir, { recursive: true })
    if (!existsSync(runFile()) || statSync(runFile()).size < MAX_FILE_BYTES) appendFileSync(runFile(), lockText(JSON.stringify(e)) + '\n')
  } catch { /* the log is a help, never a risk */ }
}

/**
 * Writes one entry. Never throws: a log that fails must not break the shop. Returns the short code (to show), and the entry
 * unless the same problem has already been written too often this run.
 */
export function logError(source: ErrorSource, where: string, err: unknown): { code: string; entry?: ErrorEntry } {
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown error')
  const message = scrub(e.message)
  const stack = scrub(e.stack ?? '')
  const frame = stack.split('\n').find((l) => /^\s+at /.test(l)) ?? ''
  const fingerprint = createHash('sha1').update(`${source}|${where}|${message.split('\n')[0]}|${frame.replace(/:\d+:\d+/g, '')}`).digest('hex').slice(0, 16)
  const code = 'E-' + fingerprint.slice(0, 4).toUpperCase()
  const n = (seen.get(fingerprint) ?? 0) + 1
  seen.set(fingerprint, n)
  if (n > MAX_PER_FINGERPRINT) return { code }
  last = Math.max(last + 1, Date.now() * 1000)
  const entry: ErrorEntry = { seq: last, id: randomBytes(8).toString('hex'), code, at: new Date().toISOString(), source, where: scrub(where).slice(0, 80), message, stack, version, fingerprint }
  writeEntry(entry)
  try { onNewEntry?.() } catch { /* never breaks the shop */ }
  return { code, entry }
}

/**
 * At app start, after the database is open: removes files older than 14 days, and moves what earlier versions kept in the database
 * (the `error_log` table, now unused) and in plain day files into this run's locked file, so nothing is lost.
 */
export function adoptOldEntries(): void {
  try {
    if (dir && existsSync(dir)) {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f)
        if (FILE_RE.test(f)) { if (Date.now() - statSync(p).mtimeMs > KEEP_DAYS * 86_400_000) unlinkSync(p); continue }
        if (/^errors-(fallback|\d{4}-\d{2}-\d{2})\.jsonl$/.test(f)) {
          for (const line of readFileSync(p, 'utf8').split('\n')) { const e = line.trim() ? parse(line.trim()) : null; if (e) writeEntry(e) }
          unlinkSync(p)
        }
      }
    }
  } catch { /* nothing to tidy */ }
  try {
    const rows = getDb().prepare('SELECT * FROM error_log ORDER BY seq').all() as { seq: number; id: string; code: string; at: string; source: ErrorSource; place: string; message: string; stack: string; version: string; fingerprint: string; uploaded: number }[]
    if (rows.length) {
      const open = (t: string): string => { try { return isLocked(t) ? unlockOwn(t) : t } catch { return '' } }
      let sentTo = 0
      for (const r of rows) {
        writeEntry({ seq: r.seq, id: r.id, code: r.code, at: r.at, source: r.source, where: open(r.place), message: open(r.message), stack: open(r.stack), version: r.version, fingerprint: r.fingerprint })
        if (r.uploaded) sentTo = Math.max(sentTo, r.seq)
      }
      if (sentTo) markUploaded(sentTo)
      getDb().prepare('DELETE FROM error_log').run() // the log lives in files now
    }
  } catch { /* no table, or the database is not usable */ }
  last = Math.max(last, ...readEntries().map((e) => e.seq), 0)
}

/** Every entry still kept, oldest first (read from the locked files in the logs folder). */
export function readEntries(): ErrorEntry[] {
  const out: ErrorEntry[] = []
  try {
    if (!dir || !existsSync(dir)) return out
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString()
    for (const f of readdirSync(dir).filter((x) => FILE_RE.test(x))) {
      for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
        const e = line.trim() ? parse(line.trim()) : null
        if (e && e.at >= cutoff) out.push(e)
      }
    }
  } catch { /* an unreadable file is skipped */ }
  const ids = new Set<string>()
  return out.sort((a, b) => a.seq - b.seq).filter((e) => !ids.has(e.id) && !!ids.add(e.id))
}

const sentSeq = (): number => {
  try { return (JSON.parse(readFileSync(join(dir, SENT_FILE), 'utf8')) as { seq?: number }).seq ?? 0 } catch { return 0 }
}

/** Entries not yet sent to MARS, oldest first. */
export function pendingUpload(limit = 1000): ErrorEntry[] {
  const done = sentSeq()
  return readEntries().filter((e) => e.seq > done).slice(0, limit)
}

/** Remembers that everything up to `seq` has reached MARS. */
export function markUploaded(seq: number): void {
  try { writeFileSync(join(dir, SENT_FILE), JSON.stringify({ seq: Math.max(seq, sentSeq()) })) } catch { /* tried again next time */ }
}

/** The text a shop sends to MARS support: a short header, then the entries (newest last). */
export function reportText(header: Record<string, string>): string {
  const list = readEntries()
  const lines = ['MARS Cosmos error report', ...Object.entries(header).map(([k, v]) => `${k}: ${scrub(v)}`), `Entries: ${list.length}`, '']
  for (const e of list) lines.push(`[${e.at}] ${e.code} ${e.source} ${e.where} v${e.version}`, e.message, e.stack, '')
  return lines.join('\n')
}

export function summary(): { count: number; last: string | null; folder: string } {
  const list = readEntries()
  return { count: list.length, last: list.length ? list[list.length - 1]!.at : null, folder: dir }
}
