import { generateKeyPairSync } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { getDb, openDb } from '../db'
import { saveShop } from './admin'
import { activateWithCode, setLicenceServer, setMachineIdForTests, setPublicKeyForTests } from './licence'
import { signLicence } from './licenceSign'
import { setCurrent } from './session'
import { getSetting } from './settings'
import { syncShopProfile } from './shopSync'

/** Settings -> Shop name and phone reach the MARS server (MongoDB), now or, after being offline, at the next check. */
const pair = generateKeyPairSync('ed25519')
const PEM = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
const PUB = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
const KEY = 'MARS-7K2Q-9XFD-4LPA'
const MACHINE = 'AAAABBBBCCCCDDDDEEEEFFFF00001111'

let server: Server
let url = ''
const seen: Record<string, string>[] = []
let down = false

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c: Buffer) => { raw += c.toString() })
    req.on('end', () => {
      res.writeHead(down ? 503 : req.url === '/v1/shop/profile' ? 200 : 404, { 'content-type': 'application/json' })
      if (!down && req.url === '/v1/shop/profile') seen.push(JSON.parse(raw) as Record<string, string>)
      res.end(JSON.stringify(down ? { error: 'Try again later.' } : { ok: true }))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => { server.close() })

const shop = { name: 'Nikita Fashion', phone: '9123456780', address: 'MG Road', gstin: '', state: '' }
const pending = () => getSetting<boolean>('shop_sync_pending', false)

beforeEach(() => {
  openDb(':memory:'); setMachineIdForTests(MACHINE); setPublicKeyForTests(PUB); setLicenceServer(url)
  delete process.env['MARS_SKIP_LICENCE']
  seen.length = 0; down = false
  setCurrent((getDb().prepare("SELECT id FROM staff WHERE role='owner'").get() as { id: string }).id)
})

describe('shop name and phone to MARS', () => {
  it('sends them with the licence key and PC id after Settings -> Shop is saved', async () => {
    activateWithCode(signLicence({ v: 1, key: KEY, machine: MACHINE, shop: 'Test', plan: 'Starter', mode: 'local', counters: 1, kind: 'full', expires: '2099-01-01', issued: new Date().toISOString() }, PEM))
    saveShop(shop)
    expect(await syncShopProfile()).toBe(true)
    expect(seen.at(-1)).toEqual({ key: KEY, machine: MACHINE, name: 'Nikita Fashion', phone: '9123456780' })
    expect(pending()).toBe(false)
  })

  it('keeps them waiting while the server cannot be reached, and sends them later', async () => {
    activateWithCode(signLicence({ v: 1, key: KEY, machine: MACHINE, shop: 'Test', plan: 'Starter', mode: 'local', counters: 1, kind: 'full', expires: '2099-01-01', issued: new Date().toISOString() }, PEM))
    down = true
    saveShop(shop)
    expect(await syncShopProfile()).toBe(false)
    expect(pending()).toBe(true)
    down = false
    expect(await syncShopProfile()).toBe(true)
    expect(seen).toHaveLength(1)
    expect(pending()).toBe(false)
    expect(await syncShopProfile()).toBe(true) // nothing waiting: no call
    expect(seen).toHaveLength(1)
  })

  it('waits until the PC is activated', async () => {
    saveShop(shop)
    expect(await syncShopProfile()).toBe(false)
    expect(seen).toHaveLength(0)
    expect(pending()).toBe(true)
  })
})
