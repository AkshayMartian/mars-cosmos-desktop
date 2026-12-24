import Database from 'better-sqlite3'
import { MIGRATIONS } from './schema'
import { addSampleTeam, removeUnusedSampleTeam, seedIfEmpty } from './seed'

let db: Database.Database | null = null
let dbFile = ''

export const getDbFile = (): string => dbFile

/** Closes the database (used before a restore replaces the file). */
export function closeDb(): void {
  db?.close()
  db = null
}

export function getDb(): Database.Database {
  if (!db) throw new Error('Database not opened')
  return db
}

/** file = path to the .db file, or ':memory:' for tests. sampleTeam (tests only): a new database also gets a Manager, Cashier and Store staff. */
export function openDb(file: string, opts: { sampleTeam?: boolean } = {}): Database.Database {
  db = new Database(file)
  dbFile = file
  db.pragma('journal_mode = WAL')
  // in WAL mode NORMAL is crash-safe for the database (only the last moments before a power cut can be lost) and avoids a disk sync on every save
  db.pragma('synchronous = NORMAL')
  db.pragma('foreign_keys = ON')
  migrate(db)
  const fresh = (db.prepare('SELECT COUNT(*) AS n FROM staff').get() as { n: number }).n === 0
  seedIfEmpty(db)
  if (fresh && opts.sampleTeam) addSampleTeam(db)
  removeUnusedSampleTeam(db)
  return db
}

function migrate(d: Database.Database): void {
  const current = d.pragma('user_version', { simple: true }) as number
  for (const m of MIGRATIONS.filter((x) => x.version > current)) {
    d.transaction(() => {
      d.exec(m.sql)
      d.pragma(`user_version = ${m.version}`)
    })()
  }
}
