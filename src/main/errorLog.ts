import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'

/**
 * The error log: what went wrong on this PC, kept in plain files (one per day) so it still works when the database is the
 * thing that is broken. Kept 14 days, at most 5 MB a day. Nothing here leaves the PC by itself; an online shop's new
 * entries are uploaded by `syncErrorLog` (services/errorSync.ts), an offline shop's owner saves a report and sends it.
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
  /** the call or screen it happened in, e.g. cat:create or Billing */
  where: string
  message: string
  stack: string
  version: string
  /** the same problem again gets the same fingerprint (the server counts them together) */
  fingerprint: string
}

const KEEP_DAYS = 14
const MAX_DAY_BYTES = 5 * 1024 * 1024
const MAX_PER_FINGERPRINT = 5 // per run: a loop does not fill the disk
const MAX_TEXT = 4000

let dir = ''
let version = ''
let last = 0
const seen = new Map<string, number>()

export function initErrorLog(folder: string, appVersion: string): void {
  dir = folder
  version = appVersion
  seen.clear()
  mkdirSync(dir, { recursive: true })
  const limit = Date.now() - KEEP_DAYS * 86_400_000
  for (const f of readdirSync(dir)) {
    if (!/^errors-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)) continue
    try { if (statSync(join(dir, f)).mtimeMs < limit) unlinkSync(join(dir, f)) } catch { /* in use: next time */ }
  }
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

const fileFor = (d = new Date()): string => join(dir, `errors-${d.toISOString().slice(0, 10)}.jsonl`)

/**
 * Writes one entry. Never throws: a log that fails must not break the shop. Returns the entry (so its code can be shown),
 * or the code alone when the same problem has already been written too often this run.
 */
export function logError(source: ErrorSource, where: string, err: unknown): { code: string; entry?: ErrorEntry } {
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown error')
  const message = scrub(e.message)
  const stack = scrub(e.stack ?? '')
  const frame = stack.split('\n').find((l) => /^\s+at /.test(l)) ?? ''
  const fingerprint = createHash('sha1').update(`${source}|${where}|${message.split('\n')[0]}|${frame.replace(/:\d+:\d+/g, '')}`).digest('hex').slice(0, 16)
  const id = randomBytes(8).toString('hex')
  const code = 'E-' + fingerprint.slice(0, 4).toUpperCase()
  const n = (seen.get(fingerprint) ?? 0) + 1
  seen.set(fingerprint, n)
  if (!dir || n > MAX_PER_FINGERPRINT) return { code }
  last = Math.max(last + 1, Date.now() * 1000)
  const entry: ErrorEntry = { seq: last, id, code, at: new Date().toISOString(), source, where: scrub(where).slice(0, 80), message, stack, version, fingerprint }
  try {
    const f = fileFor()
    if (!existsSync(f) || statSync(f).size < MAX_DAY_BYTES) appendFileSync(f, JSON.stringify(entry) + '\n')
  } catch { /* the log is a help, never a risk */ }
  return { code, entry }
}

/** Every entry still kept, oldest first. */
export function readEntries(): ErrorEntry[] {
  if (!dir || !existsSync(dir)) return []
  const out: ErrorEntry[] = []
  for (const f of readdirSync(dir).filter((x) => /^errors-\d{4}-\d{2}-\d{2}\.jsonl$/.test(x)).sort()) {
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
      if (!line.trim()) continue
      try { out.push(JSON.parse(line) as ErrorEntry) } catch { /* a half-written line */ }
    }
  }
  return out.sort((a, b) => a.seq - b.seq)
}

/* ---------- upload progress: the highest seq the server has ---------- */

const markFile = (): string => join(dir, 'uploaded.json')
export function uploadedUpTo(): number {
  try { return (JSON.parse(readFileSync(markFile(), 'utf8')) as { seq: number }).seq || 0 } catch { return 0 }
}
export function markUploaded(seq: number): void {
  try { writeFileSync(markFile(), JSON.stringify({ seq })) } catch { /* tried again next time */ }
}
export const pendingUpload = (): ErrorEntry[] => { const from = uploadedUpTo(); return readEntries().filter((e) => e.seq > from) }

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
