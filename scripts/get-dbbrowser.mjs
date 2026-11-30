// Puts DB Browser for SQLite (portable, win64) in vendor/db-browser so the installer can ship it
// (package.json "extraResources" -> <install folder>\resources\DB Browser for SQLite; shortcuts in build/installer.nsh).
// Runs before every `npm run dist`; does nothing once the folder is there. The download is checked against a fixed SHA-256.
// To move to a newer DB Browser: change VERSION and SHA256 (from the new zip), delete vendor/db-browser, run npm run dist.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const VERSION = '3.13.1'
const SHA256 = '22375e275ec42d96de1d3b8e9ea4ed86d2a3505c4d0ffcbd1af67aa4003e5e4d'
const URL = `https://github.com/sqlitebrowser/sqlitebrowser/releases/download/v${VERSION}/DB.Browser.for.SQLite-v${VERSION}-win64.zip`
const DEST = join(import.meta.dirname, '..', 'vendor', 'db-browser')
const EXE = join(DEST, 'DB Browser for SQLite.exe')

if (existsSync(EXE)) {
  console.log(`[db-browser] already in ${DEST}`)
  process.exit(0)
}
console.log(`[db-browser] downloading DB Browser for SQLite ${VERSION} ...`)
const res = await fetch(URL)
if (!res.ok) throw new Error(`[db-browser] download failed: HTTP ${res.status}`)
const zip = Buffer.from(await res.arrayBuffer())
const got = createHash('sha256').update(zip).digest('hex')
if (got !== SHA256) throw new Error(`[db-browser] the download does not match the expected SHA-256 (got ${got}). Not used.`)

const tmp = join(tmpdir(), `db-browser-${VERSION}.zip`)
writeFileSync(tmp, zip)
rmSync(DEST, { recursive: true, force: true })
mkdirSync(DEST, { recursive: true })
// Windows' own tar.exe (bsdtar) unpacks zip files
execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', tmp, '-C', DEST], { stdio: 'inherit' })
rmSync(tmp, { force: true })
if (!existsSync(EXE)) throw new Error('[db-browser] unpacked, but DB Browser for SQLite.exe is missing')
// keep only the SQLite edition: the SQLCipher one (encrypted databases) is not needed
rmSync(join(DEST, 'DB Browser for SQLCipher.exe'), { force: true })
console.log(`[db-browser] ready in ${DEST} (${readFileSync(EXE).length} bytes exe)`)
