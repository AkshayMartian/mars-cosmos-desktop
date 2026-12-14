import { generateKeyPairSync } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...a: unknown[]) => Promise<unknown>>()
vi.mock('electron', () => {
  const noop = () => undefined
  return {
    ipcMain: { handle: (c: string, f: (e: unknown, ...a: unknown[]) => Promise<unknown>) => handlers.set(c, (...a) => f({}, ...a)) },
    shell: { openPath: async () => '' }, dialog: {},
    BrowserWindow: class { static getFocusedWindow = noop; static getAllWindows = () => [] }, app: { getVersion: () => '1', getPath: () => '', isPackaged: false }, nativeImage: {}, Menu: {}
  }
})

import { getDb, openDb } from './db'
import { registerIpc } from './ipc'
import { coinCfg } from './services/coins'
import { saveCoins } from './services/admin'
import { hasFeature, licenceStatus, machineId, setMachineIdForTests, setPublicKeyForTests } from './services/licence'
import { signLicence } from './services/licenceSign'
import { setCurrent } from './services/session'

const pair = generateKeyPairSync('ed25519')
const call = async (ch: string, ...a: unknown[]) => (await handlers.get(ch)!(...a)) as { ok: boolean; error?: string }
function activate(extra: { features?: string[]; kind?: 'full' | 'trial' }) {
  openDb(':memory:', { sampleTeam: true }); setCurrent(null)
  setMachineIdForTests('AAAABBBBCCCCDDDDEEEEFFFF00001111')
  setPublicKeyForTests(pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))
  const token = signLicence({ v: 1, key: 'MARS-7K2Q-9XFD-4LPA', machine: machineId(), shop: 'Test', plan: 'basic', mode: 'cloud', counters: 1, kind: extra.kind ?? 'full', expires: '2099-12-31', issued: '2026-11-28', ...(extra.features ? { features: extra.features } : {}) }, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string)
  getDb().prepare("INSERT INTO settings(key,value) VALUES('licence',?)").run(JSON.stringify({ token, via: 'code', at: '2026-11-28', checkedAt: null }))
  registerIpc()
  setCurrent((getDb().prepare("SELECT id FROM staff WHERE role='owner'").get() as { id: string }).id)
}
afterEach(() => { setMachineIdForTests(null); setPublicKeyForTests(null) })

describe('the plan decides what the app offers', () => {
  it('a plan without Alterations: every alteration call is refused with a plain message, the rest still works', async () => {
    activate({ features: ['coins'] })
    expect(licenceStatus().features).toEqual(['coins'])
    expect(hasFeature('alterations')).toBe(false)
    for (const ch of ['alt:list', 'alt:create', 'alt:context', 'alt:saveConfig']) expect(await call(ch)).toEqual({ ok: false, error: 'Alterations is not in your plan. Ask MARS to upgrade your plan.' })
    expect((await call('cat:products')).ok).toBe(true)
  })

  it('a plan with Alterations: the calls reach the feature', async () => {
    activate({ features: ['alterations'] })
    expect((await call('alt:counts')).ok).toBe(true)
    expect((await call('alt:context')).ok).toBe(true)
  })

  it('a plan without Coins: coins are off whatever was saved, and cannot be switched on', async () => {
    activate({ features: ['alterations', 'coins'] })
    saveCoins({ on: true, per: 100, value: 1, expiryMonths: 6, maxPct: 20 })
    expect(coinCfg().on).toBe(true)
    // the plan changes to one without coins at the next refresh
    const token = signLicence({ v: 1, key: 'MARS-7K2Q-9XFD-4LPA', machine: machineId(), shop: 'Test', plan: 'basic', mode: 'cloud', counters: 1, kind: 'full', expires: '2099-12-31', issued: '2026-11-28', features: ['alterations'] }, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string)
    getDb().prepare("UPDATE settings SET value=? WHERE key='licence'").run(JSON.stringify({ token, via: 'code', at: '2026-11-28', checkedAt: null }))
    expect(coinCfg().on).toBe(false)
    expect(() => saveCoins({ on: true, per: 100, value: 1, expiryMonths: 6, maxPct: 20 })).toThrow('Coins (loyalty) is not in your plan')
    expect((await call('billing:context')).ok).toBe(true)
  })

  it('a licence with no feature list (older ones) and a trial are not restricted', async () => {
    activate({})
    expect(licenceStatus().features).toBeNull()
    expect(hasFeature('alterations') && hasFeature('coins')).toBe(true)
    expect((await call('alt:counts')).ok).toBe(true)
    activate({ kind: 'trial', features: [] })
    expect(licenceStatus().features).toBeNull()
    expect(hasFeature('coins')).toBe(true)
  })
})
