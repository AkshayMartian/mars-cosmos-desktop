import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDb, openDb } from '../db'
import { backupInfo } from './admin'
import { setPhotoDir, saveTemp } from '../photoStore'
import { createProduct, listCategories } from './catalogue'
import { backupPhotos, cloudBackupNow, cloudEnabled, cloudLatest, collectTables } from './cloudBackup'
import { machineId, setMachineIdForTests, setPublicKeyForTests } from './licence'
import { signLicence } from './licenceSign'
import { setCurrent } from './session'

beforeEach(() => { openDb(':memory:', { sampleTeam: true }); setCurrent(null) })

describe('cloud backup data', () => {
  it('has every table except the local backup list, and never PINs, the recovery code or the licence', () => {
    const d = getDb()
    d.prepare("INSERT INTO settings(key,value) VALUES('licence','{\"token\":\"MARSL1.x\"}'),('recovery','{\"hash\":\"h\"}'),('receipt','{}') ON CONFLICT(key) DO UPDATE SET value=excluded.value").run()
    const t = collectTables()
    expect(Object.keys(t)).toEqual(expect.arrayContaining(['bills', 'bill_lines', 'stock_moves', 'products', 'variants', 'customers', 'staff', 'settings']))
    expect(t['backups']).toBeUndefined()
    expect(t['staff']!.length).toBeGreaterThan(0)
    expect(t['staff']!.every((s) => !('pin_hash' in s) && 'name' in s)).toBe(true)
    const keys = t['settings']!.map((s) => s['key'])
    expect(keys).toContain('receipt')
    expect(keys).not.toContain('licence')
    expect(keys).not.toContain('recovery')
    expect(JSON.stringify(t)).not.toMatch(/scrypt\$/) // no PIN hash anywhere
  })
})

describe('online / offline mode (chosen at onboarding, carried in the licence)', () => {
  const pair = generateKeyPairSync('ed25519')
  const PEM = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  const activate = (mode: 'cloud' | 'local') => {
    setMachineIdForTests('AAAABBBBCCCCDDDDEEEEFFFF00001111')
    setPublicKeyForTests(pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))
    const token = signLicence({ v: 1, key: 'MARS-7K2Q-9XFD-4LPA', machine: machineId(), shop: 'Test', plan: 'smart', mode, counters: 1, kind: 'full', expires: '2099-12-31', issued: '2026-11-28' }, PEM)
    getDb().prepare("INSERT INTO settings(key,value) VALUES('licence',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify({ token, via: 'code', at: '2026-11-28', checkedAt: null }))
  }
  const owner = () => setCurrent((getDb().prepare("SELECT id FROM staff WHERE role='owner'").get() as { id: string }).id)
  afterEach(() => { setMachineIdForTests(null); setPublicKeyForTests(null) })

  it('online: cloud backup and restore are offered', () => {
    activate('cloud'); owner()
    expect(cloudEnabled()).toBe(true)
    expect(backupInfo().cloudEnabled).toBe(true)
  })
  it('offline: hidden, and refused even if called directly', async () => {
    activate('local'); owner()
    expect(cloudEnabled()).toBe(false)
    expect(backupInfo().cloudEnabled).toBe(false)
    await expect(cloudBackupNow()).rejects.toThrow('offline mode')
    await expect(cloudLatest()).rejects.toThrow('offline mode')
  })
  it('a PC that is not activated has no cloud backup', () => {
    owner()
    expect(cloudEnabled()).toBe(false)
  })
})

describe('cloud backup of product photos (DigitalOcean Spaces)', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x01, 0xff, 0xd9])
  const setup = (): string => {
    setPhotoDir(mkdtempSync(join(tmpdir(), 'mars-cb-')))
    setCurrent((getDb().prepare("SELECT id FROM staff WHERE role='owner'").get() as { id: string }).id)
    const cat = listCategories()[0]!.id
    const { id } = createProduct({ name: 'Polo', brand: '', categoryId: cat, mrp: 100_000, salePrice: 100_000, cost: 50_000, sizes: ['M'], colours: ['Blue'], opening: {}, photos: { Blue: saveTemp(jpeg) } })
    return id
  }
  afterEach(() => vi.unstubAllGlobals())

  it('sends only the photos the server asks for, to the signed link, and reports them stored', async () => {
    const id = setup()
    const puts: { url: string; type: string; bytes: number }[] = []
    vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>; body: Uint8Array }) => { puts.push({ url, type: init.headers['content-type']!, bytes: init.body.length }); return { ok: true } })
    const steps: { step: string; body: Record<string, unknown> }[] = []
    const call = (async (step: string, body: Record<string, unknown>) => {
      steps.push({ step, body })
      if (step === 'photos/plan') return { uploads: [{ file: `${id}-blue.jpg`, url: 'https://spaces.example/put-1' }], skipped: 0 }
      return { stored: 1, failed: [] }
    }) as Parameters<typeof backupPhotos>[0]
    const r = await backupPhotos(call)
    expect(r).toEqual({ total: 1, uploaded: 1, failed: 0 })
    expect(puts).toEqual([{ url: 'https://spaces.example/put-1', type: 'image/jpeg', bytes: jpeg.length }])
    expect(steps.map((s) => s.step)).toEqual(['photos/plan', 'photos/done'])
    expect(steps[1]!.body).toMatchObject({ uploaded: [{ file: `${id}-blue.jpg`, size: jpeg.length }], keep: [`${id}-blue.jpg`] })
  })

  it('counts a photo the cloud already has as uploaded, without sending it again', async () => {
    setup()
    const fetched = vi.fn()
    vi.stubGlobal('fetch', fetched)
    const call = (async (step: string) => (step === 'photos/plan' ? { uploads: [], skipped: 1 } : { stored: 0, failed: [] })) as Parameters<typeof backupPhotos>[0]
    expect(await backupPhotos(call)).toEqual({ total: 1, uploaded: 1, failed: 0 })
    expect(fetched).not.toHaveBeenCalled()
  })

  it('reports a failed upload (retried next backup) and never throws', async () => {
    const id = setup()
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 403 }))
    const call = (async (step: string) => (step === 'photos/plan' ? { uploads: [{ file: `${id}-blue.jpg`, url: 'https://spaces.example/x' }], skipped: 0 } : { stored: 0, failed: [] })) as Parameters<typeof backupPhotos>[0]
    const r = await backupPhotos(call)
    expect(r).toMatchObject({ total: 1, uploaded: 0, failed: 1 })
    expect(r.note).toMatch(/could not be uploaded/)
    const down = (async () => { throw new Error('offline') }) as Parameters<typeof backupPhotos>[0]
    expect(await backupPhotos(down)).toMatchObject({ failed: 1, note: expect.stringContaining('offline') })
  })

  it('has nothing to do when no product has a photo', async () => {
    setPhotoDir(mkdtempSync(join(tmpdir(), 'mars-cb-')))
    expect(await backupPhotos((async () => { throw new Error('should not be called') }) as Parameters<typeof backupPhotos>[0])).toEqual({ total: 0, uploaded: 0, failed: 0 })
  })
})
