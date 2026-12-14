import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDb, openDb } from '../db'
import { deactivateThisPc, licenceStatus, machineId, setMachineIdForTests, setPublicKeyForTests } from './licence'
import { signLicence } from './licenceSign'
import { setCurrent } from './session'

const pair = generateKeyPairSync('ed25519')
const as = (role: string) => setCurrent((getDb().prepare('SELECT id FROM staff WHERE role=?').get(role) as { id: string }).id)
beforeEach(() => {
  openDb(':memory:', { sampleTeam: true }); setCurrent(null)
  setMachineIdForTests('AAAABBBBCCCCDDDDEEEEFFFF00001111')
  setPublicKeyForTests(pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'))
  const token = signLicence({ v: 1, key: 'MARS-7K2Q-9XFD-4LPA', machine: machineId(), shop: 'Test', plan: 'smart', mode: 'cloud', counters: 1, kind: 'full', expires: '2099-12-31', issued: '2026-11-28' }, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string)
  getDb().prepare("INSERT INTO settings(key,value) VALUES('licence',?)").run(JSON.stringify({ token, via: 'code', at: '2026-11-28', checkedAt: null }))
})
afterEach(() => { setMachineIdForTests(null); setPublicKeyForTests(null) })

describe('Deactivate this PC (user menu)', () => {
  it('the owner forgets the activation: the Activate screen is asked for again, the shop data stays, and it is in the audit log', () => {
    expect(licenceStatus().state).not.toBe('none')
    as('owner')
    getDb().prepare("INSERT INTO settings(key,value) VALUES('receipt','{\"x\":1}') ON CONFLICT(key) DO NOTHING").run()
    deactivateThisPc()
    expect(licenceStatus().state).toBe('none')
    expect(getDb().prepare("SELECT 1 FROM settings WHERE key='receipt'").get()).toBeTruthy()
    expect(getDb().prepare("SELECT action FROM audit_log WHERE action='licence_deactivate'").all()).toHaveLength(1)
  })

  it('nobody else can do it, and nobody who is not signed in', () => {
    as('manager')
    expect(() => deactivateThisPc()).toThrow()
    setCurrent(null)
    expect(() => deactivateThisPc()).toThrow()
    expect(licenceStatus().state).not.toBe('none')
  })
})
