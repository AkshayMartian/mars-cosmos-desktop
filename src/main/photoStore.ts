import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Product photos live as small JPEG files on this PC (not inside the database); the table `product_photos` says which
 * colour of which product each file belongs to. A chosen photo is first saved as tmp-<uuid>.jpg and gets its permanent
 * name (<productId>-<colour>.jpg) when it is attached to a product colour. No electron import, so it can be tested.
 */
let dir = ''

export function setPhotoDir(d: string): void {
  dir = d
  mkdirSync(dir, { recursive: true })
}

const SAFE = /^[A-Za-z0-9-]+\.(jpg|pdf)$/ // file names only, never paths (.pdf: supplier bills)

/** "Dark Blue" → "dark-blue"; always safe in a file name. */
export function slug(text: string): string {
  const s = text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return s || 'colour'
}

export function saveTemp(bytes: Buffer, ext: 'jpg' | 'pdf' = 'jpg'): string {
  const name = `tmp-${randomUUID()}.${ext}`
  writeFileSync(join(dir, name), bytes)
  return name
}

/** Throws unless this is a photo the chooser really made (checked before anything is saved, so nothing is half-done). */
export function assertTemp(tmpName: string, pdfOk = false): void {
  if (!SAFE.test(tmpName) || !tmpName.startsWith('tmp-') || (!pdfOk && !tmpName.endsWith('.jpg'))) throw new Error('That photo is not valid. Choose it again.')
  if (!existsSync(join(dir, tmpName))) throw new Error('The chosen photo was not found. Choose it again.')
}

/** Give a chosen (temporary) photo its permanent name, replacing any file already called that. */
export function promoteAs(tmpName: string, finalName: string): string {
  if (!SAFE.test(finalName) || finalName.startsWith('tmp-')) throw new Error('That photo is not valid. Choose it again.')
  assertTemp(tmpName, finalName.endsWith('.pdf'))
  renameSync(join(dir, tmpName), join(dir, finalName))
  return finalName
}

/** The product photo files on this PC that exist (name and size), for the cloud backup. */
export function photoSize(name: string): number | null {
  if (!SAFE.test(name) || name.startsWith('tmp-')) return null
  try { return statSync(join(dir, name)).size } catch { return null }
}
export function readPhotoFile(name: string): Buffer {
  if (!SAFE.test(name)) throw new Error('That photo name is not valid.')
  return readFileSync(join(dir, name))
}
export function hasPhotoFile(name: string): boolean { return SAFE.test(name) && existsSync(join(dir, name)) }
/** A photo that came back from the cloud: written under its own name (never a path). */
export function writePhotoFile(name: string, bytes: Buffer): void {
  if (!SAFE.test(name) || name.startsWith('tmp-')) throw new Error('That photo name is not valid.')
  writeFileSync(join(dir, name), bytes)
}

/** Where a kept file is on this PC, or null when it is not there. */
export function filePath(name: string): string | null { return SAFE.test(name) && existsSync(join(dir, name)) ? join(dir, name) : null }

export function removeFile(name: string): void {
  if (SAFE.test(name)) rmSync(join(dir, name), { force: true })
}

/** Temporary picks that were never saved (the user chose a photo, then left) are cleaned up. */
export function purgeTemp(olderThanMs: number): number {
  let n = 0
  for (const f of readdirSync(dir)) {
    if (!f.startsWith('tmp-') || !SAFE.test(f)) continue
    try {
      if (Date.now() - statSync(join(dir, f)).mtimeMs > olderThanMs) { rmSync(join(dir, f), { force: true }); n++ }
    } catch { /* ignore a file that vanished */ }
  }
  return n
}

export function readDataUrl(name: string | null): string | null {
  if (!name || !SAFE.test(name)) return null
  try {
    return `data:image/jpeg;base64,${readFileSync(join(dir, name)).toString('base64')}`
  } catch {
    return null
  }
}
