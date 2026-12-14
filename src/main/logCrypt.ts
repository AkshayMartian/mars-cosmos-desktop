import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'

/**
 * Error notes written to a file are locked with a password, so the file can only be read by someone who has it (MARS support).
 * AES-256-GCM, the key made from the password with scrypt. A locked text starts with `MARSLOG1:`. The password is kept in the app
 * (support hands the file back to MARS); it keeps the notes from casual reading, it is not a vault.
 */
export const LOG_PASSWORD = 'MarsTechnolabs'
/** Used while the lock was first made; texts locked with it (earlier test builds) can still be read. */
const OLD_PASSWORDS = ['MarsTechnolab']
const PREFIX = 'MARSLOG1:'
const keys = new Map<string, Buffer>()
const keyFor = (pw: string): Buffer => {
  let k = keys.get(pw)
  if (!k) { k = scryptSync(pw, 'mars-cosmos-error-log', 32); keys.set(pw, k) }
  return k
}

export const isLocked = (text: string): boolean => text.startsWith(PREFIX)

export function lockText(text: string, pw = LOG_PASSWORD): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', keyFor(pw), iv)
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
}

/** Throws `Wrong password, or this is not a MARS error report.` when the text cannot be opened with the password. */
export function unlockText(text: string, pw: string): string {
  try {
    if (!isLocked(text)) throw new Error('not locked')
    const raw = Buffer.from(text.slice(PREFIX.length).trim(), 'base64')
    const d = createDecipheriv('aes-256-gcm', keyFor(pw), raw.subarray(0, 12))
    d.setAuthTag(raw.subarray(12, 28))
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
  } catch {
    throw new Error('Wrong password, or this is not a MARS error report.')
  }
}

/** Opens a text the app itself locked: with the current password, or an earlier one. */
export function unlockOwn(text: string): string {
  for (const pw of [LOG_PASSWORD, ...OLD_PASSWORDS]) { try { return unlockText(text, pw) } catch { /* try the next */ } }
  throw new Error('Cannot open this text.')
}
