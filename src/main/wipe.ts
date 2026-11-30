import Database from 'better-sqlite3'
import { existsSync, rmSync } from 'node:fs'
import { resolveDbPath } from './config'

/**
 * "Delete all shop data" from the uninstaller (only when the person answers Yes there; never on an update).
 * The uninstaller starts the app once with --wipe-shop-data and MARS_UNINSTALL_WIPE=1, then removes the app data folder itself.
 * Deleted here: the database wherever it lives (config.json can point it outside the app data folder) and every backup file
 * this app made (a USB or second-disk backup folder included). Copies the owner made by hand, and the MARS cloud copy, are not touched.
 * No electron import, so it can be tested.
 */
export const WIPE_FLAG = '--wipe-shop-data'

export function isWipeRequest(argv: readonly string[], env: NodeJS.ProcessEnv): boolean {
  return argv.includes(WIPE_FLAG) && env['MARS_UNINSTALL_WIPE'] === '1' // both: a stray flag on a shortcut never deletes anything
}

export function wipeShopData(userData: string, env: NodeJS.ProcessEnv = {}): { db: string; backups: number } {
  const db = resolveDbPath(userData, env)
  let backups = 0
  if (existsSync(db)) {
    let files: string[] = []
    try {
      const d = new Database(db, { readonly: true, fileMustExist: true })
      try { files = (d.prepare('SELECT file FROM backups').all() as { file: string }[]).map((r) => r.file) } finally { d.close() }
    } catch { /* not a Mars Cosmos database, or no backups table: only the file goes */ }
    for (const f of files) {
      try { if (existsSync(f)) { rmSync(f, { force: true }); backups++ } } catch { /* a drive that is not connected */ }
    }
  }
  for (const ext of ['', '-wal', '-shm', '-journal', '.restore']) rmSync(db + ext, { force: true })
  return { db, backups }
}
