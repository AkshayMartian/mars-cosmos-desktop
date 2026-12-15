import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDb, openDb } from '../db'
import { initErrorLog, logError, pendingUpload } from '../errorLog'
import { startErrorUpload, syncErrorLog } from './errorSync'
import { machineId, setLicenceServer, setMachineIdForTests, setPublicKeyForTests } from './licence'
import { signLicence } from './licenceSign'
import { setCurrent } from './session'

const pair = generateKeyPairSync('ed25519')
const PEM = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const activate = (mode: 'cloud' | 'local') => {
  setMachineIdForTests('AAAABBBBCCCCDDDDEEEEFFFF00001111')
  setPublicKeyForTests(pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))
  const token = signLicence({ v: 1, key: 'MARS-7K2Q-9XFD-4LPA', machine: machineId(), shop: 'Test', plan: 'smart', mode, counters: 1, kind: 'full', expires: '2099-12-31', issued: '2026-11-28' }, PEM)
  getDb().prepare("INSERT INTO settings(key,value) VALUES('licence',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify({ token, via: 'code', at: '2026-11-28', checkedAt: null }))
}
const sent: Array<{ url: string; body: { key: string; machine: string; entries: Array<{ where: string }> } }> = []
const server = (ok = true) => vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
  if (!ok) throw new TypeError('fetch failed')
  sent.push({ url, body: JSON.parse(init.body) })
  return { ok: true, status: 200, json: async () => ({ ok: true }) }
}))

beforeEach(() => {
  sent.length = 0
  openDb(':memory:', { sampleTeam: true }); setCurrent(null)
  initErrorLog(mkdtempSync(join(tmpdir(), 'mars-sync-')), '1.0.0')
  setLicenceServer('https://mars.example')
})
afterEach(() => { vi.unstubAllGlobals(); setMachineIdForTests(null); setPublicKeyForTests(null) })

describe('error log upload', () => {
  it('online: sends the new entries once, with the licence key and PC id, and not again', async () => {
    activate('cloud'); server()
    logError('ipc', 'a:b', new TypeError('one')); logError('ipc', 'c:d', new TypeError('two'))
    expect(await syncErrorLog()).toEqual({ sent: 2 })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ url: 'https://mars.example/v1/errors/report', body: { key: 'MARS-7K2Q-9XFD-4LPA', machine: 'AAAABBBBCCCCDDDDEEEEFFFF00001111' } })
    expect(sent[0]!.body.entries.map((e) => e.where)).toEqual(['a:b', 'c:d'])
    expect(pendingUpload()).toHaveLength(0)
    expect(await syncErrorLog()).toEqual({ sent: 0 })
    expect(sent).toHaveLength(1)
    logError('ipc', 'e:f', new TypeError('three')) // a later one goes alone
    await syncErrorLog()
    expect(sent[1]!.body.entries.map((e) => e.where)).toEqual(['e:f'])
  })

  it('online without internet: the entries wait and go with the next try', async () => {
    activate('cloud'); server(false)
    logError('ipc', 'a:b', new TypeError('one'))
    expect(await syncErrorLog()).toMatchObject({ sent: 0, error: expect.stringContaining('No internet') })
    expect(pendingUpload()).toHaveLength(1)
    server(true)
    expect(await syncErrorLog()).toEqual({ sent: 1 })
    expect(pendingUpload()).toHaveLength(0)
  })

  it('offline mode (data on this PC only): nothing is ever sent, the entries stay in the log', async () => {
    activate('local'); server()
    logError('ipc', 'a:b', new TypeError('one'))
    expect(await syncErrorLog()).toEqual({ sent: 0 })
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
    expect(pendingUpload()).toHaveLength(1)
  })

  it('a PC that is not activated sends nothing and does not fail', async () => {
    server()
    logError('ipc', 'a:b', new TypeError('one'))
    await expect(syncErrorLog()).resolves.toEqual({ sent: 0 })
    expect(vi.mocked(fetch)).not.toHaveBeenCalled()
  })

  it('sends a long queue in batches of 50', async () => {
    activate('cloud'); server()
    for (let i = 0; i < 120; i++) logError('ipc', `ch:${i}`, new TypeError('m' + i)) // different places = different problems
    expect(await syncErrorLog()).toEqual({ sent: 120 })
    expect(sent.map((s) => s.body.entries.length)).toEqual([50, 50, 20])
  })

  describe('automatic upload whenever the PC is online', () => {
    afterEach(() => { vi.useRealTimers() })

    it('sends a new error about 10 seconds after it happens, and many in a row together', async () => {
      vi.useFakeTimers()
      activate('cloud'); server()
      const stop = startErrorUpload(() => true)
      logError('ipc', 'a:b', new TypeError('one'))
      logError('ipc', 'c:d', new TypeError('two'))
      expect(sent).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(10_000)
      expect(sent).toHaveLength(1)
      expect(sent[0]!.body.entries.map((e) => e.where)).toEqual(['a:b', 'c:d'])
      stop()
    })

    it('without internet nothing is tried, and the waiting errors go within 5 minutes of the internet coming back', async () => {
      vi.useFakeTimers()
      activate('cloud'); server()
      let online = false
      const stop = startErrorUpload(() => online)
      logError('ipc', 'a:b', new TypeError('one'))
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(vi.mocked(fetch)).not.toHaveBeenCalled()
      expect(pendingUpload()).toHaveLength(1)
      online = true
      await vi.advanceTimersByTimeAsync(5 * 60_000)
      expect(sent).toHaveLength(1)
      expect(pendingUpload()).toHaveLength(0)
      stop()
    })

    it('an offline shop (data on this PC only) is never uploaded, even when the PC has internet', async () => {
      vi.useFakeTimers()
      activate('local'); server()
      const stop = startErrorUpload(() => true)
      logError('ipc', 'a:b', new TypeError('one'))
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(vi.mocked(fetch)).not.toHaveBeenCalled()
      stop()
    })
  })
})
