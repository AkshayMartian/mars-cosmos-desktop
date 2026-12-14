import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import type { ErrorEntry } from './errorLog'
import { unlockText } from './logCrypt'

/**
 * Opens a locked `.marslog` file with the password the person typed: a run file of the error log (many locked lines) or a report
 * saved from Settings → Help (one locked text). No shop login is needed: the password is the only key. A wrong password gives a plain message.
 */
export function openLogFile(path: string, password: string): string {
  if (!/\.marslog$/i.test(String(path))) throw new Error('Choose a .marslog file.')
  let lines: string[]
  try { lines = readFileSync(path, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean) } catch { throw new Error('That file could not be read.') }
  if (!lines.length) throw new Error('This file is empty.')
  const texts = lines.map((l) => unlockText(l, String(password ?? '')))
  if (lines.length === 1 && !texts[0]!.startsWith('{')) return texts[0]! // a saved report: the text as it is
  const out = ['MARS Cosmos error log', `File: ${basename(path)}`, `Entries: ${texts.length}`, '']
  for (const t of texts) {
    try {
      const e = JSON.parse(t) as ErrorEntry
      out.push(`[${e.at}] ${e.code} ${e.source} ${e.where} v${e.version}`, e.message, e.stack, '')
    } catch { out.push(t, '') }
  }
  return out.join('\n')
}
