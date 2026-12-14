import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { getDb } from './db'

/**
 * The error log: what went wrong on this PC. It is kept in the `error_log` table of the shop's database (kept 14 days) and an online
 * shop's new rows are uploaded to MARS (services/errorSync.ts), where the admin portal shows them per shop. An offline shop's owner
 * saves a report instead (Settings → Help).
 * When the database itself is the problem (not open yet, broken), the entry goes to a small file in the logs folder instead, and is
 * moved into the table the next time the app starts with a working database (`adoptFileEntries`).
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

/** Takes personal details out of a text: 10-digit numbers (mobiles), e-mail addresses, the Windows user name in paths. */
export function scrub(text: string): string {
  return String(text ?? '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]')
    .replace(/(?<![\w.])\+?\d[\d\s-]{8,}\d(?![\w])/g, '[number]')
    .replace(/([A-Za-z]:\\Users\\)[^\\\s]+/gi, '$1~')
    .replace(/(\/(?:Users|home)\/)[^/\s]+/g, '$1~')
    .slice(0, MAX_TEXT)
}

const fallbackFile = (): string => join(dir, `errors-fallback.jsonl`)

interface Row { seq: number; id: string; code: string; at: string; source: ErrorSource; place: string; message: string; stack: string; version: string; fingerprint: string }
const fromRow = (r: Row): ErrorEntry => ({ seq: r.seq, id: r.id, code: r.code, at: r.at, source: r.source, where: r.place, message: r.message, stack: r.stack, version: r.version, fingerprint: r.fingerprint })

function insert(e: ErrorEntry): void {
  getDb().prepare('INSERT OR IGNORE INTO error_log (seq,id,code,at,source,place,message,stack,version,fingerprint,uploaded) VALUES (?,?,?,?,?,?,?,?,?,?,0)')
    .run(e.seq, e.id, e.code, e.at, e.source, e.where, e.message, e.stack, e.version, e.fingerprint)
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
  try { insert(entry) } catch {
    // the database is not there (yet) or is the problem: keep it in a file until it is
    try { if (dir && (!existsSync(fallbackFile()) || statSync(fallbackFile()).size < MAX_FILE_BYTES)) appendFileSync(fallbackFile(), JSON.stringify(entry) + '\n') } catch { /* the log is a help, never a risk */ }
  }
  return { code, entry }
}

/**
 * After the database is open: moves what was written to the fallback file into the table, and removes entries older than 14 days
 * (and the first version's day files, which are read once and deleted).
 */
export function adoptFileEntries(): void {
  try {
    if (dir && existsSync(dir)) {
      for (const f of readdirSync(dir).filter((x) => /^errors-(fallback|\d{4}-\d{2}-\d{2})\.jsonl$/.test(x))) {
        for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
          if (!line.trim()) continue
          try { insert(JSON.parse(line) as ErrorEntry) } catch { /* a half-written line */ }
        }
        unlinkSync(join(dir, f))
      }
    }
    getDb().prepare('DELETE FROM error_log WHERE at < ?').run(new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString())
    const top = getDb().prepare('SELECT MAX(seq) AS m FROM error_log').get() as { m: number | null }
    last = Math.max(last, top.m ?? 0)
  } catch { /* nothing to adopt, or the database is not usable */ }
}

/** Every entry still kept, oldest first. */
export function readEntries(): ErrorEntry[] {
  try { return (getDb().prepare('SELECT * FROM error_log ORDER BY seq').all() as Row[]).map(fromRow) } catch { return [] }
}

/** Entries not yet sent to MARS, oldest first. */
export function pendingUpload(limit = 1000): ErrorEntry[] {
  try { return (getDb().prepare('SELECT * FROM error_log WHERE uploaded=0 ORDER BY seq LIMIT ?').all(limit) as Row[]).map(fromRow) } catch { return [] }
}

/** Marks everything up to `seq` as sent. */
export function markUploaded(seq: number): void {
  try { getDb().prepare('UPDATE error_log SET uploaded=1 WHERE seq<=?').run(seq) } catch { /* tried again next time */ }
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
