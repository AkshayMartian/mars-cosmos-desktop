import { createHmac, randomBytes } from 'node:crypto'
import { photoObjectKey, presign, spacesFrom, type SpacesConfig } from './spaces'
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join } from 'node:path'
import { MongoClient, type Db } from 'mongodb'
import { createTransport } from 'nodemailer'
import type { LicencePayload } from '@shared/licence'
import { hashPin, isWeakPin } from '../services/pin'
import { signLicence } from '../services/licenceSign'
import { pinChangedEmail, pinResetEmail, type Email } from './emailTemplates'
import { RESET_PAGE } from './page'

/**
 * DEVELOPMENT ONLY. Stands in for the MARS admin portal so the desktop app can be tried without starting it:
 * the same addresses (/v1/activate, /v1/refresh, /v1/shop/profile, /v1/pin-reset/*), the same MongoDB, the same emails. It reads its secrets (MongoDB link, SMTP login,
 * licence signing key) from `.local-server/` in this project, which is git-ignored and not part of the installer. An installed app never
 * loads this file (index.ts only imports it when the app is not packaged), so shop PCs never hold these secrets.
 * The reset link in the email opens a small page served from here (http://127.0.0.1:4150/reset-pin), so it works on this PC only.
 */

const PORT = Number(process.env['MARS_DEV_SERVER_PORT']) || 4150 // another port only to try a second copy beside a running app
const RESET_MINUTES = 15
const MAX_SENDS = 4
const MAX_EMAILS_PER_HOUR = 5
const HOUR = 3_600_000
const NOT_ACTIVATED = 'This PC is not activated with MARS. Contact MARS support.'
const BAD_KEY = 'The activation key or the mobile number is not valid. Check both and try again.'
const DEAD_LINK = 'This link has expired or was already used. Open Mars Cosmos on the shop PC and tap Forgot PIN again.'
const KEY_RE = /^MARS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/

type Doc = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
interface Local { mongoUri: string; mongoDb: string; smtpUrl: string; smtpFrom: string; secret: string; privatePem: string; spaces: SpacesConfig | null }

export function loadLocalConfig(root: string): Local | null {
  const dir = join(root, '.local-server')
  if (!existsSync(join(dir, '.env')) || !existsSync(join(dir, 'licence-private.pem'))) return null
  const env = Object.fromEntries(readFileSync(join(dir, '.env'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]))
  if (!env['MONGODB_URI']) return null
  return {
    mongoUri: env['MONGODB_URI'], mongoDb: env['MONGODB_DB'] || 'mars_cosmos', smtpUrl: env['SMTP_URL'] ?? '', smtpFrom: env['SMTP_FROM'] || 'MARS Cosmos <no-reply@example.com>',
    secret: env['OTP_SECRET'] || randomBytes(32).toString('hex'), privatePem: readFileSync(join(dir, 'licence-private.pem'), 'utf8'),
    spaces: spacesFrom({ SPACES_ENDPOINT: env['SPACES_ENDPOINT'], SPACES_REGION: env['SPACES_REGION'], SPACES_BUCKET: env['SPACES_BUCKET'], SPACES_KEY: env['SPACES_KEY'], SPACES_SECRET: env['SPACES_SECRET'] })
  }
}

const maskEmail = (email: string): string => {
  const [local = '', domain = ''] = email.split('@')
  return `${local.length > 2 ? local.slice(0, 2) : local.slice(0, 1)}•••@${domain}`
}
const hashToken = (secret: string, token: string): string => createHmac('sha256', secret).update('pin-reset\n' + token).digest('base64url')
const ymd = (d: Date): string => d.toISOString().slice(0, 10)
function licenceDates(days: number, now: Date): { issued: string; expires: string } {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days - 1))
  return { issued: ymd(now), expires: ymd(end) }
}

class HttpError extends Error { constructor(readonly status: number, message: string) { super(message) } }

export async function startDevServer(root: string, log: (m: string) => void = console.log): Promise<{ url: string; close: () => Promise<void> } | null> {
  const cfg = loadLocalConfig(root)
  if (!cfg) return null
  const client = new MongoClient(cfg.mongoUri, { serverSelectionTimeoutMS: 10_000 })
  let dbPromise: Promise<Db> | null = null
  const db = (): Promise<Db> => (dbPromise ??= client.connect().then(() => client.db(cfg.mongoDb)).catch((e) => { dbPromise = null; throw e }))
  const mail = cfg.smtpUrl ? createTransport(cfg.smtpUrl) : null
  const baseUrl = `http://127.0.0.1:${PORT}`

  const sendMail = async (to: string, m: Email): Promise<void> => {
    if (!mail) return log(`[dev server] email to ${maskEmail(to)}: ${m.subject}\n${m.text}`) // no SMTP login: print instead
    await mail.sendMail({ from: cfg.smtpFrom, to, subject: m.subject, text: m.text, html: m.html })
  }

  /** The shop and owner behind a licence key, only for the PC the key was activated on. */
  async function identify(d: Db, key: string, machine: string) {
    const k = await d.collection('activation_keys').findOne({ key })
    if (!k || k['status'] !== 'activated' || k['machineId'] !== machine) return null
    const shopId = k['shopId'] as string
    const shop = await d.collection('shops').findOne({ shopId })
    const owner = await d.collection('owners').findOne({ shopId })
    return shop && owner ? { shopId, shop, owner } : null
  }
  const audit = (d: Db, shopId: string, action: string, details: Doc = {}) => d.collection('audit_log').insertOne({ shopId, action, at: new Date(), details })
  const identity = (src: Doc): { key: string; machine: string } => {
    const key = String(src['key'] ?? '').trim().toUpperCase()
    const machine = String(src['machine'] ?? '').trim()
    if (!KEY_RE.test(key) || machine.length < 8 || machine.length > 128) throw new HttpError(400, NOT_ACTIVATED)
    return { key, machine }
  }

  /* ---------- activation ---------- */
  /** What the shop's plan includes (the same as the backend's featuresFor): from the plans collection, else the built-in defaults, plus the shop's add-ons. */
  const DEFAULT_INCLUDES: Record<string, string[]> = { basic: ['alterations'], smart: ['alterations', 'coins'], pro: ['alterations', 'coins', 'serial'] }
  async function featuresOf(d: Db, shop: Doc): Promise<string[]> {
    const plan = await d.collection('plans').findOne({ key: shop['plan'] })
    const includes = (plan?.['includes'] as string[] | undefined) ?? DEFAULT_INCLUDES[String(shop['plan'])] ?? []
    const extra = Array.isArray(shop['addons']) ? (shop['addons'] as unknown[]).filter((a): a is string => typeof a === 'string') : []
    return [...new Set([...includes, ...extra])]
  }
  async function activate(b: Doc): Promise<Doc> {
    const d = await db()
    const key = String(b['key'] ?? '').trim().toUpperCase().replace(/\s+/g, '')
    const mobile = String(b['mobile'] ?? '').replace(/\D/g, '').slice(-10)
    const machine = String(b['machine'] ?? '').trim()
    if (!KEY_RE.test(key) || !/^[6-9]\d{9}$/.test(mobile) || machine.length < 8) throw new HttpError(400, BAD_KEY)
    const keys = d.collection('activation_keys')
    const doc = await keys.findOne({ key })
    if (!doc) throw new HttpError(400, BAD_KEY)
    if (doc['status'] === 'revoked') throw new HttpError(403, 'This activation key has been cancelled. Contact MARS support.')
    if ((doc['failedAttempts'] ?? 0) >= 10) throw new HttpError(429, 'Too many wrong attempts with this key. Contact MARS support.')
    if (doc['mobile'] !== mobile) { await keys.updateOne({ key }, { $inc: { failedAttempts: 1 } }); throw new HttpError(400, BAD_KEY) }
    const now = new Date()
    if (doc['status'] === 'issued' && doc['expiresAt'] && doc['expiresAt'] <= now) throw new HttpError(410, 'This activation key has expired. Ask MARS support for a new one.')
    if (doc['status'] === 'activated' && doc['machineId'] !== machine) throw new HttpError(409, 'This key is already activated on another PC. Contact MARS support to move it.')
    const shopId = doc['shopId'] as string
    const shop = await d.collection('shops').findOne({ shopId })
    const owner = await d.collection('owners').findOne({ shopId })
    if (!shop || !owner) throw new HttpError(500, 'This shop record is incomplete. Contact MARS support.')
    if (shop['status'] === 'suspended') throw new HttpError(403, 'This shop is suspended. Contact MARS support.')

    let { licenceIssued, licenceExpires } = doc as { licenceIssued?: string; licenceExpires?: string }
    if (doc['status'] === 'issued') {
      const dates = licenceDates(doc['licenceDays'] ?? 365, now)
      const claimed = await keys.findOneAndUpdate({ key, status: 'issued' }, { $set: { status: 'activated', activatedAt: now, machineId: machine, licenceIssued: dates.issued, licenceExpires: dates.expires } })
      if (!claimed) throw new HttpError(409, 'This key was just activated on another PC. Contact MARS support.')
      licenceIssued = dates.issued; licenceExpires = dates.expires
      await d.collection('shops').updateOne({ shopId }, { $set: { status: 'active', updatedAt: now } })
      await audit(d, shopId, 'licence_activated', { key: key.slice(0, 9) + '••••-••••' })
    }
    await d.collection('devices').updateOne({ shopId, machineId: machine }, { $set: { key, lastCheckAt: now }, $setOnInsert: { activatedAt: now } }, { upsert: true })
    const payload: LicencePayload = {
      v: 1, key, machine, shop: shop['name'], plan: shop['plan'], mode: shop['mode'], counters: shop['counters'] ?? 1, kind: 'full', expires: licenceExpires!, issued: licenceIssued!, features: await featuresOf(d, shop)
    }
    // the same reply as the real server: the licence and the shop's details (the app fills Settings and the setup wizard from them)
    return {
      licence: signLicence(payload, cfg!.privatePem),
      shop: { name: shop['name'], description: shop['description'] ?? '', contactNumber: shop['contactNumber'], gstin: shop['gstin'] ?? '', address: shop['address'] },
      owner: { fullName: owner['fullName'], mobile: owner['mobile'] }
    }
  }

  /* ---------- check-in: a fresh licence from what MongoDB holds now (renewals, plan changes) ---------- */
  async function refresh(b: Doc): Promise<Doc> {
    const d = await db()
    const { key, machine } = identity(b)
    const doc = await d.collection('activation_keys').findOne({ key })
    if (!doc) throw new HttpError(403, NOT_ACTIVATED)
    if (doc['status'] === 'revoked') throw new HttpError(403, 'This licence has been cancelled. Contact MARS support.')
    if (doc['status'] !== 'activated' || doc['machineId'] !== machine) throw new HttpError(403, 'This licence belongs to another PC. Contact MARS support.')
    if (!doc['licenceIssued'] || !doc['licenceExpires']) throw new HttpError(500, 'This licence record is incomplete. Contact MARS support.')
    const shopId = doc['shopId'] as string
    const shop = await d.collection('shops').findOne({ shopId })
    if (!shop) throw new HttpError(500, 'This shop record is incomplete. Contact MARS support.')
    if (shop['status'] === 'suspended') throw new HttpError(403, 'This shop is suspended. Contact MARS support.')
    const now = new Date()
    await d.collection('devices').updateOne({ shopId, machineId: machine }, { $set: { key, lastCheckAt: now }, $setOnInsert: { activatedAt: now } }, { upsert: true })
    const payload: LicencePayload = {
      v: 1, key, machine, shop: shop['name'], plan: shop['plan'], mode: shop['mode'], counters: shop['counters'] ?? 1, kind: 'full', expires: doc['licenceExpires'], issued: doc['licenceIssued'], features: await featuresOf(d, shop)
    }
    // the shop's details too (the app uses them only while its own are still the unconfirmed ones taken from MARS)
    return {
      licence: signLicence(payload, cfg!.privatePem), expires: doc['licenceExpires'],
      shop: { name: shop['name'], description: shop['description'] ?? '', contactNumber: shop['contactNumber'], gstin: shop['gstin'] ?? '', address: shop['address'] }
    }
  }

  /* ---------- shop name and phone from Settings -> Shop (same as the backend's /v1/shop/profile) ---------- */
  async function shopProfile(b: Doc): Promise<Doc> {
    const d = await db()
    const { key, machine } = identity(b)
    const name = String(b['name'] ?? '').trim()
    const phone = String(b['phone'] ?? '').trim()
    if (name.length < 2 || name.length > 80 || (phone && !/^[6-9][0-9]{9}$/.test(phone))) throw new HttpError(400, 'Check the shop name (2 to 80 characters) and the phone (10-digit mobile).')
    const doc = await d.collection('activation_keys').findOne({ key })
    if (!doc || doc['status'] !== 'activated' || doc['machineId'] !== machine) throw new HttpError(403, NOT_ACTIVATED)
    const shopId = doc['shopId'] as string
    const shop = await d.collection('shops').findOne({ shopId })
    if (!shop) throw new HttpError(403, NOT_ACTIVATED)
    if (shop['status'] === 'suspended') throw new HttpError(403, 'This shop is suspended. Contact MARS support.')
    const set: Doc = { name, ...(phone ? { contactNumber: phone } : {}) }
    const changed = Object.keys(set).filter((k) => shop[k] !== set[k])
    if (!changed.length) return { ok: true, changed: [] }
    const details = Object.fromEntries(changed.map((k) => [k, { from: shop[k] ?? null, to: set[k] }]))
    await d.collection('shops').updateOne({ shopId }, { $set: { ...set, updatedAt: new Date() } })
    await d.collection('audit_log').insertOne({ shopId, action: 'shop_profile_updated', at: new Date(), by: 'Shop app', details })
    return { ok: true, changed }
  }

  /* ---------- the error log (same as the backend's /v1/errors/report): every entry kept in app_errors, an entry sent twice kept once ---------- */
  const HEX16 = /^[0-9a-f]{16}$/
  async function errorsReport(b: Doc): Promise<Doc> {
    const d = await db()
    const shopId = await cloudShop(d, b, true) // the error log comes from every shop, offline mode too
    const entries = b['entries']
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 50) throw new HttpError(400, 'The error report was not in the expected form.')
    const col = d.collection('app_errors')
    const receivedAt = new Date()
    let kept = 0
    for (const raw of entries as Doc[]) {
      const at = new Date(String(raw['at']))
      const text = (v: unknown, max: number): string => String(v ?? '').slice(0, max)
      if (!HEX16.test(String(raw['id'])) || !HEX16.test(String(raw['fingerprint'])) || Number.isNaN(at.getTime()) || !['ipc', 'main', 'renderer', 'crash'].includes(String(raw['source']))) throw new HttpError(400, 'The error report was not in the expected form.')
      if (await col.findOne({ shopId, id: String(raw['id']) })) continue
      await col.insertOne({ id: String(raw['id']), at, code: text(raw['code'], 12), source: String(raw['source']), where: text(raw['where'], 80), message: text(raw['message'], 4000), stack: text(raw['stack'], 4000), version: text(raw['version'], 30), fingerprint: String(raw['fingerprint']), shopId, machineId: String(b['machine']), receivedAt })
      kept++
    }
    return { ok: true, received: kept }
  }

  /* ---------- cloud backup: the whole SQLite data into pos_<table>, every record stamped with shopId (same as the portal) ---------- */
  const TABLE_RE = /^[a-z][a-z0-9_]{0,39}$/
  async function cloudShop(d: Db, b: Doc, allowLocal = false): Promise<string> {
    const { key, machine } = identity(b)
    const k = await d.collection('activation_keys').findOne({ key })
    if (!k || k['status'] !== 'activated' || k['machineId'] !== machine) throw new HttpError(403, NOT_ACTIVATED)
    const shop = await d.collection('shops').findOne({ shopId: k['shopId'] })
    if (!shop) throw new HttpError(403, NOT_ACTIVATED)
    if (shop['status'] === 'suspended') throw new HttpError(403, 'This shop is suspended. Contact MARS support.')
    if (shop['mode'] === 'local' && !allowLocal) throw new HttpError(403, 'Your plan keeps data on this PC only. Ask MARS to move you to a plan with cloud backup.')
    return k['shopId'] as string
  }
  async function cloudStart(b: Doc): Promise<Doc> {
    const d = await db()
    const shopId = await cloudShop(d, b)
    const tables = (b['tables'] ?? {}) as Record<string, number>
    if (typeof tables !== 'object' || Object.entries(tables).some(([t, n]) => !TABLE_RE.test(t) || !Number.isInteger(n) || n < 0)) throw new HttpError(400, 'The backup data was not in the expected form.')
    const backupId = randomBytes(12).toString('hex')
    const expected = Object.values(tables).reduce((a, n) => a + n, 0)
    await d.collection('cloud_backups').insertOne({ backupId, shopId, machineId: String(b['machine']), status: 'uploading', tables, schema: Number.isInteger(b['schema']) ? b['schema'] : null, expected, received: 0, startedAt: new Date() })
    return { backupId }
  }
  async function cloudRows(b: Doc): Promise<Doc> {
    const d = await db()
    const shopId = await cloudShop(d, b)
    const table = String(b['table'] ?? '')
    const rows = b['rows'] as Doc[]
    if (!TABLE_RE.test(table) || !Array.isArray(rows) || rows.length > 1000) throw new HttpError(400, 'The backup data was not in the expected form.')
    const run = await d.collection('cloud_backups').findOne({ backupId: String(b['backupId']), shopId, status: 'uploading' })
    if (!run) throw new HttpError(400, 'This upload is no longer open. Start the cloud backup again.')
    if (!(table in run['tables'])) throw new HttpError(400, `The table ${table} was not announced at the start.`)
    if (rows.length) {
      await d.collection('pos_' + table).insertMany(rows.map((r) => ({ ...r, shopId, backupId: run['backupId'] })))
      await d.collection('cloud_backups').updateOne({ backupId: run['backupId'] }, { $inc: { received: rows.length } })
    }
    return { ok: true, received: rows.length }
  }
  async function cloudFinish(b: Doc): Promise<Doc> {
    const d = await db()
    const shopId = await cloudShop(d, b)
    const backupId = String(b['backupId'] ?? '')
    const run = await d.collection('cloud_backups').findOne({ backupId, shopId, status: 'uploading' })
    if (!run) throw new HttpError(400, 'This upload is no longer open. Start the cloud backup again.')
    if (run['received'] !== run['expected']) throw new HttpError(400, `Only ${run['received']} of ${run['expected']} records arrived. Start the cloud backup again.`)
    const known = (await d.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => n.startsWith('pos_'))
    for (const name of new Set([...known, ...Object.keys(run['tables']).map((t) => 'pos_' + t)])) {
      await d.collection(name).createIndex({ shopId: 1, backupId: 1 })
      await d.collection(name).deleteMany({ shopId, backupId: { $ne: backupId } }) // keep one complete copy per shop
    }
    const now = new Date()
    await d.collection('cloud_backups').updateOne({ backupId }, { $set: { status: 'complete', finishedAt: now } })
    await d.collection('cloud_backups').updateMany({ shopId, backupId: { $ne: backupId }, status: { $in: ['uploading', 'complete'] } }, { $set: { status: 'replaced' } })
    const tableCount = Object.keys(run['tables']).length
    await audit(d, shopId, 'cloud_backup', { records: run['expected'], tables: tableCount, machineId: String(b['machine']) })
    return { ok: true, records: run['expected'], tables: tableCount, at: now.toISOString() }
  }

  /* ---------- product photos in DigitalOcean Spaces (same as the backend's /v1/backup/cloud/photos/*) ---------- */
  const PHOTO = /^[A-Za-z0-9-]{1,120}\.(jpg|pdf)$/
  const storage = (): SpacesConfig => { if (!cfg!.spaces) throw new HttpError(503, 'Photo storage is not set up on the MARS server yet. Your data was backed up; photos stay on this PC.'); return cfg!.spaces }
  const photoList = (v: unknown, withSize: boolean): Doc[] => {
    if (!Array.isArray(v) || v.length > 5000) throw new HttpError(400, 'The backup data was not in the expected form. Update the app and try again.')
    return v.map((x) => {
      const file = String(withSize ? (x as Doc)['file'] : x)
      const size = withSize ? Number((x as Doc)['size']) : 0
      if (!PHOTO.test(file) || (withSize && !(Number.isInteger(size) && size > 0 && size <= 10_000_000))) throw new HttpError(400, 'The backup data was not in the expected form. Update the app and try again.')
      return { file, size }
    })
  }
  async function photosPlan(b: Doc): Promise<Doc> {
    const d = await db(); const shopId = await cloudShop(d, b); const sp = storage()
    const files = photoList(b['files'], true)
    const have = new Map((await d.collection('photo_files').find({ shopId }).toArray()).map((x) => [x['file'], x['size']]))
    const todo = files.filter((f) => have.get(f['file']) !== f['size'])
    return { uploads: todo.map((f) => ({ file: f['file'], url: presign(sp, 'PUT', photoObjectKey(shopId, f['file']), 900) })), skipped: files.length - todo.length }
  }
  async function photosDone(b: Doc): Promise<Doc> {
    const d = await db(); const shopId = await cloudShop(d, b); const sp = storage()
    const uploaded = photoList(b['uploaded'], true)
    const keep = new Set(photoList(b['keep'], false).map((f) => f['file']))
    const failed: string[] = []
    let stored = 0
    for (const f of uploaded) {
      try {
        const r = await fetch(presign(sp, 'HEAD', photoObjectKey(shopId, f['file']), 120), { method: 'HEAD' })
        if (!r.ok || Number(r.headers.get('content-length')) !== f['size']) throw new Error('not found')
        await d.collection('photo_files').updateOne({ shopId, file: f['file'] }, { $set: { size: f['size'], at: new Date() } }, { upsert: true })
        stored++
      } catch { failed.push(f['file']) }
    }
    let removed = 0
    for (const x of await d.collection('photo_files').find({ shopId }).toArray()) {
      if (keep.has(x['file'])) continue
      await fetch(presign(sp, 'DELETE', photoObjectKey(shopId, x['file']), 120), { method: 'DELETE' }).catch(() => undefined)
      await d.collection('photo_files').deleteMany({ shopId, file: x['file'] })
      removed++
    }
    const total = await d.collection('photo_files').countDocuments({ shopId })
    await audit(d, shopId, 'cloud_backup_photos', { uploaded: stored, failed: failed.length, removed, total })
    return { stored, failed, removed, total }
  }
  async function photosUrls(b: Doc): Promise<Doc> {
    const d = await db(); const shopId = await cloudShop(d, b); const sp = storage()
    const files = photoList(b['files'], false).map((f) => f['file'] as string)
    const have = new Set((await d.collection('photo_files').find({ shopId }).toArray()).map((x) => x['file']))
    return { downloads: files.filter((f) => have.has(f)).map((f) => ({ file: f, url: presign(sp, 'GET', photoObjectKey(shopId, f), 900) })), missing: files.filter((f) => !have.has(f)) }
  }

  async function cloudLatest(b: Doc): Promise<Doc> {
    const d = await db()
    const shopId = await cloudShop(d, b)
    const run = await d.collection('cloud_backups').findOne({ shopId, status: 'complete' }, { sort: { finishedAt: -1 } })
    if (!run) return { backup: null }
    return { backup: { backupId: run['backupId'], at: (run['finishedAt'] as Date).toISOString(), records: run['expected'], tables: run['tables'], schema: run['schema'] ?? null } }
  }
  async function cloudDownload(b: Doc): Promise<Doc> {
    const d = await db()
    const shopId = await cloudShop(d, b)
    const backupId = String(b['backupId'] ?? '')
    const table = String(b['table'] ?? '')
    const skip = Number(b['skip']), limit = Number(b['limit'])
    if (!TABLE_RE.test(table) || !Number.isInteger(skip) || skip < 0 || !Number.isInteger(limit) || limit < 1 || limit > 1000) throw new HttpError(400, 'The request was not in the expected form.')
    const run = await d.collection('cloud_backups').findOne({ backupId, shopId, status: 'complete' })
    if (!run) throw new HttpError(404, 'That cloud backup is no longer available. Check the latest one and try again.')
    if (!(table in run['tables'])) throw new HttpError(400, `The table ${table} is not in that cloud backup.`)
    const rows = await d.collection('pos_' + table).find({ shopId, backupId }, { projection: { _id: 0, shopId: 0, backupId: 0 } }).sort({ _id: 1 }).skip(skip).limit(limit).toArray()
    return { rows }
  }

  /* ---------- owner forgot PIN ---------- */
  async function pinRequest(b: Doc): Promise<Doc> {
    const d = await db()
    const { key, machine } = identity(b)
    const who = await identify(d, key, machine)
    if (!who) throw new HttpError(403, NOT_ACTIVATED)
    if (who.shop['status'] === 'suspended') throw new HttpError(403, 'This shop is suspended. Contact MARS support.')
    const { shopId } = who
    const pins = d.collection('pin_resets')
    const now = new Date()
    const recent = await d.collection('audit_log').countDocuments({ shopId, action: 'pin_reset_email_sent', at: { $gt: new Date(now.getTime() - HOUR) } })
    if (recent >= MAX_EMAILS_PER_HOUR) throw new HttpError(429, 'Too many reset emails for this shop. Try again in an hour.')

    const token = randomBytes(32).toString('base64url')
    const tokenHash = hashToken(cfg!.secret, token)
    const expiresAt = new Date(now.getTime() + RESET_MINUTES * 60_000)
    const resetId = String(b['resetId'] ?? '')
    let id: string
    if (b['resend'] && /^[0-9a-f]{24}$/.test(resetId)) {
      const cur = await pins.findOne({ resetId, shopId, machineId: machine, status: 'pending', expiresAt: { $gt: now } })
      if (!cur) throw new HttpError(400, 'This reset is no longer open. Start the PIN reset again.')
      if ((cur['sendCount'] ?? 1) >= MAX_SENDS) throw new HttpError(429, 'The email was already sent three times. Check the inbox and the spam folder, or try again later.')
      await pins.updateOne({ resetId }, { $set: { tokenHash, expiresAt, lastSentAt: now }, $inc: { sendCount: 1 } })
      id = resetId
    } else {
      await pins.updateMany({ shopId, status: 'pending' }, { $set: { status: 'expired' } }) // an older link stops working
      id = randomBytes(12).toString('hex')
      await pins.insertOne({ resetId: id, shopId, tokenHash, machineId: machine, status: 'pending', sendCount: 1, expiresAt, lastSentAt: now, createdAt: now })
    }
    const email = String(who.owner['email'])
    try {
      await sendMail(email, pinResetEmail(String(who.shop['name']), `${baseUrl}/reset-pin?token=${token}`, RESET_MINUTES))
    } catch (e) {
      log(`[dev server] reset email failed: ${e instanceof Error ? e.message : e}`)
      await pins.updateOne({ resetId: id }, { $set: { status: 'expired' } })
      throw new HttpError(502, 'The email could not be sent. Try again in a moment.')
    }
    await audit(d, shopId, 'pin_reset_email_sent', { resend: !!b['resend'] })
    return { resetId: id, emailHint: maskEmail(email), expiresInSec: RESET_MINUTES * 60 }
  }

  async function pinValidate(q: URLSearchParams): Promise<Doc> {
    const d = await db()
    const token = q.get('token') ?? ''
    const doc = token.length >= 20 ? await d.collection('pin_resets').findOne({ tokenHash: hashToken(cfg!.secret, token), status: 'pending', expiresAt: { $gt: new Date() } }) : null
    if (!doc) throw new HttpError(410, DEAD_LINK)
    const shop = await d.collection('shops').findOne({ shopId: doc['shopId'] })
    return { shop: shop?.['name'] ?? '', minutesLeft: Math.max(1, Math.ceil((doc['expiresAt'].getTime() - Date.now()) / 60_000)) }
  }

  async function pinComplete(b: Doc): Promise<Doc> {
    const d = await db()
    const token = String(b['token'] ?? '')
    const pin = String(b['pin'] ?? '')
    if (token.length < 20) throw new HttpError(410, DEAD_LINK)
    if (!/^\d{4}$/.test(pin)) throw new HttpError(400, 'Exactly 4 digits.')
    if (isWeakPin(pin) || ['4321', '0123', '1212'].includes(pin)) throw new HttpError(400, 'Not an easy PIN like 1111, 1234 or 0000.')
    const newPinHash = hashPin(pin)
    const now = new Date()
    // single use: the first request to flip pending -> ready wins
    const doc = await d.collection('pin_resets').findOneAndUpdate({ tokenHash: hashToken(cfg!.secret, token), status: 'pending', expiresAt: { $gt: now } }, { $set: { status: 'ready', usedAt: now, newPinHash } })
    if (!doc) throw new HttpError(410, DEAD_LINK)
    const shopId = doc['shopId'] as string
    await d.collection('owners').updateOne({ shopId }, { $set: { pinHash: newPinHash, pinUpdatedAt: now, updatedAt: now } })
    await audit(d, shopId, 'pin_reset_completed')
    const owner = await d.collection('owners').findOne({ shopId })
    const shop = await d.collection('shops').findOne({ shopId })
    if (owner) await sendMail(String(owner['email']), pinChangedEmail(String(shop?.['name'] ?? 'your shop'))).catch((e: unknown) => log(`[dev server] PIN changed email failed: ${e instanceof Error ? e.message : e}`))
    return { ok: true }
  }

  async function pinStatus(q: URLSearchParams): Promise<Doc> {
    const d = await db()
    const { key, machine } = identity(Object.fromEntries(q))
    const resetId = q.get('resetId') ?? ''
    if (!/^[0-9a-f]{24}$/.test(resetId)) throw new HttpError(400, NOT_ACTIVATED)
    const who = await identify(d, key, machine)
    if (!who) throw new HttpError(403, NOT_ACTIVATED)
    const doc = await d.collection('pin_resets').findOne({ resetId, shopId: who.shopId, machineId: machine })
    if (!doc) return { status: 'expired' }
    if (doc['status'] === 'ready') return { status: 'ready', pinHash: doc['newPinHash'] }
    return doc['status'] === 'pending' && doc['expiresAt'] > new Date() ? { status: 'waiting' } : { status: 'expired' }
  }

  async function pinApplied(b: Doc): Promise<Doc> {
    const d = await db()
    const { key, machine } = identity(b)
    const resetId = String(b['resetId'] ?? '')
    const who = await identify(d, key, machine)
    if (!who) throw new HttpError(403, NOT_ACTIVATED)
    const r = await d.collection('pin_resets').updateOne({ resetId, shopId: who.shopId, machineId: machine, status: 'ready' }, { $set: { status: 'applied', appliedAt: new Date() }, $unset: { newPinHash: '' } })
    if (r.matchedCount) await audit(d, who.shopId, 'pin_reset_applied', { machineId: machine })
    return { ok: true }
  }

  /* ---------- HTTP ---------- */
  const readJson = (req: IncomingMessage): Promise<Doc> => new Promise((resolve) => {
    let raw = ''
    req.on('data', (c: Buffer) => { raw += c.toString(); if (raw.length > 16_000_000) req.destroy() }) // a cloud backup batch can be a few MB
    req.on('end', () => { try { resolve(raw ? (JSON.parse(raw) as Doc) : {}) } catch { resolve({}) } })
  })
  const send = (res: ServerResponse, code: number, body: unknown, type = 'application/json'): void => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }

  const server: Server = createServer((req, res) => {
    void (async () => {
      const u = new URL(req.url ?? '/', baseUrl)
      try {
        if (req.method === 'GET' && u.pathname === '/reset-pin') return send(res, 200, RESET_PAGE, 'text/html; charset=utf-8')
        if (req.method === 'POST' && u.pathname === '/v1/activate') return send(res, 200, await activate(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/refresh') return send(res, 200, await refresh(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/shop/profile') return send(res, 200, await shopProfile(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/errors/report') return send(res, 200, await errorsReport(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/backup/cloud/start') return send(res, 200, await cloudStart(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/backup/cloud/rows') return send(res, 200, await cloudRows(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/backup/cloud/finish') return send(res, 200, await cloudFinish(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/backup/cloud/photos/plan') return send(res, 200, await photosPlan(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/backup/cloud/photos/done') return send(res, 200, await photosDone(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/backup/cloud/photos/urls') return send(res, 200, await photosUrls(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/backup/cloud/latest') return send(res, 200, await cloudLatest(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/backup/cloud/download') return send(res, 200, await cloudDownload(await readJson(req)))
        if (req.method === 'POST' && u.pathname === '/v1/pin-reset/request') return send(res, 200, await pinRequest(await readJson(req)))
        if (req.method === 'GET' && u.pathname === '/v1/pin-reset/validate') return send(res, 200, await pinValidate(u.searchParams))
        if (req.method === 'POST' && u.pathname === '/v1/pin-reset/complete') return send(res, 200, await pinComplete(await readJson(req)))
        if (req.method === 'GET' && u.pathname === '/v1/pin-reset/status') return send(res, 200, await pinStatus(u.searchParams))
        if (req.method === 'POST' && u.pathname === '/v1/pin-reset/applied') return send(res, 200, await pinApplied(await readJson(req)))
        return send(res, 404, { error: 'This address is not available in the development server.' })
      } catch (e) {
        if (e instanceof HttpError) return send(res, e.status, { error: e.message })
        log(`[dev server] ${u.pathname}: ${e instanceof Error ? e.message : e}`)
        // Atlas answers a PC whose internet address is not on its access list with a TLS alert 80 ("internal error"): say so, it is not the internet
        const ipBlocked = /alert number 80|tlsv1 alert internal error/i.test(String((e as { message?: string })?.message ?? '') + String((e as { cause?: unknown })?.cause ?? ''))
        return send(res, 503, { error: ipBlocked
          ? 'MongoDB Atlas refused this PC (development): its internet address is not on the Atlas access list. In Atlas, open Network Access and add the current IP address of this PC, then try again.'
          : 'The MARS database could not be reached. Check the internet and try again.' })
      }
    })()
  })
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(PORT, '127.0.0.1', resolve) })
  log(`[dev server] standing in for the MARS portal on ${baseUrl} (MongoDB ${cfg.mongoDb})`)
  return { url: baseUrl, close: async () => { server.close(); await client.close().catch(() => undefined) } }
}
