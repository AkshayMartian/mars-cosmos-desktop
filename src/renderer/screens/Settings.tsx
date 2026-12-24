import { menuFor } from '@shared/types'
import { useCallback, useEffect, useState } from 'react'
import type { AllSettings, BackupInfo, CustomRole, StaffAdminRow } from '@shared/settings'
import { fmtDate, Modal, useMsg } from '../ui'

import { RoleModal, StaffModal, blankRole, blankStaff, type RoleForm, type StaffForm } from './SettingsTabs'
import { useFeature } from '../features'
import { AUTO_PRINT_KEY } from '../autoPrint'
import { shopErrors } from '@shared/shopValidation'


const changed = (): void => { window.dispatchEvent(new Event('mars:settings-saved')) }

/** one row of a settings card: a title with a small line under it, and the control on the right */
function Set({ title, hint, first, children }: { title: string; hint?: React.ReactNode; first?: boolean; children?: React.ReactNode }) {
  return (
    <div className={first ? 'set first' : 'set'}>
      <div className="g"><b>{title}</b>{hint && <small>{hint}</small>}</div>
      {children}
    </div>
  )
}
const LOW_STEPS = [1, 2, 3, 5]
const Toggle = ({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) => <button type="button" role="switch" aria-checked={on} aria-label={label} className={on ? 'tog on' : 'tog'} onClick={onClick} />

/** The page has the four cards of the prototype: Shop & GST, Billing, Staff, Devices & backup. */
export function Settings() {
  const [all, setAll] = useState<AllSettings | null>(null)
  const { run, node } = useMsg()
  useEffect(() => { void run(() => window.api.settings.get()).then((a) => a && setAll(a)) }, [run])
  return (
    <>
      <div className="head"><h1>Settings</h1></div>
      {node}
      {!all ? <div className="empty">Loading…</div> : (
        <div className="setpage">
          <ShopCard all={all} setAll={setAll} />
          <BillingCard all={all} setAll={setAll} />
          <StaffCard />
          <DevicesCard all={all} setAll={setAll} />
        </div>
      )}
    </>
  )
}

/* ---------- Shop & GST ---------- */

function ShopCard({ all, setAll }: { all: AllSettings; setAll: (a: AllSettings) => void }) {
  const [name, setName] = useState(all.shop.name)
  const [gstin, setGstin] = useState(all.shop.gstin)
  const { run, node } = useMsg()
  const f = { ...all.shop, name, gstin }
  const errs = shopErrors(f)
  const dirty = name !== all.shop.name || gstin !== all.shop.gstin
  const chargeGst = all.gst !== 'unregistered'
  const save = () => void run(() => window.api.settings.saveShop(f), 'Shop details saved.').then((shop) => { if (shop) { setAll({ ...all, shop }); changed() } })
  return (
    <section className="panel setcard">
      <h3>Shop & GST</h3>
      {node}
      <label className="l" htmlFor="s-n">Shop name</label>
      <input id="s-n" className="fi" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <label className="l" htmlFor="s-g">GSTIN</label>
      <input id="s-g" className="fi mono" maxLength={15} placeholder="24AAAAA1111A1Z5" autoComplete="off" spellCheck={false} value={gstin}
        onChange={(e) => { const g = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); setGstin(g) }} />
      {(errs.name || errs.gstin || errs.state) && dirty && <div role="alert" className="seterr">{errs.name ?? errs.gstin ?? errs.state}</div>}
      {dirty && <div className="setsave"><button className="btn p" disabled={Object.keys(errs).length > 0} onClick={save}>Save</button></div>}
      <Set title="Charge GST" hint="Switch off for non-GST shops">
        <Toggle on={chargeGst} label="Charge GST" onClick={() => void run(() => window.api.settings.saveGst(chargeGst ? 'unregistered' : 'regular'), 'GST saved. New bills use it.').then((g) => g && setAll({ ...all, gst: g }))} />
      </Set>
    </section>
  )
}

/* ---------- Billing ---------- */

const COIN_STEPS = [50, 100, 200]

function BillingCard({ all, setAll }: { all: AllSettings; setAll: (a: AllSettings) => void }) {
  const hasCoins = useFeature('coins')
  const { run, node } = useMsg()
  const c = all.coins
  const steps = COIN_STEPS.includes(c.per) ? COIN_STEPS : [...COIN_STEPS, c.per].sort((a, b) => a - b)
  const saveCoins = (next: AllSettings['coins']) => void run(() => window.api.settings.saveCoins(next)).then((v) => v && setAll({ ...all, coins: v }))
  return (
    <section className="panel setcard">
      <h3>Billing</h3>
      {node}
      {hasCoins ? (
        <>
          <Set first title="Loyalty coins" hint={c.on ? `1 coin for every ₹${c.per} spent` : 'Off'}>
            <Toggle on={c.on} label="Loyalty coins" onClick={() => saveCoins({ ...c, on: !c.on })} />
          </Set>
          {c.on && (
            <Set title="Coin rate" hint="Spend this much to earn 1 coin">
              <div className="seg">{steps.map((r) => <button key={r} type="button" className={c.per === r ? 'on' : ''} onClick={() => saveCoins({ ...c, per: r })}>₹{r}</button>)}</div>
            </Set>
          )}
        </>
      ) : <Set first title="Loyalty coins" hint="Not in your plan" />}
      <Set title="Low-stock alert at" hint="Sizes at or below this number show as low">
        <div className="seg">{(LOW_STEPS.includes(all.lowStock) ? LOW_STEPS : [...LOW_STEPS, all.lowStock].sort((x, y) => x - y)).map((n) => <button key={n} type="button" className={all.lowStock === n ? 'on' : ''} onClick={() => void run(() => window.api.settings.saveLowStock(n)).then((v) => v !== undefined && setAll({ ...all, lowStock: v }))}>{n}</button>)}</div>
      </Set>
    </section>
  )
}

/* ---------- Staff ---------- */

function StaffCard() {
  const [rows, setRows] = useState<StaffAdminRow[]>([])
  const [roles, setRoles] = useState<CustomRole[]>([])
  const [roleEdit, setRoleEdit] = useState<RoleForm | null>(null)
  const [edit, setEdit] = useState<StaffForm | null>(null)
  const { run, node } = useMsg()
  const load = useCallback(() => {
    void run(() => Promise.all([window.api.settings.staff(), window.api.settings.roles()])).then((r) => { if (r) { setRows(r[0]); setRoles(r[1]) } })
  }, [run])
  useEffect(load, [load])
  const open = (s?: StaffAdminRow) => setEdit(s
    ? { id: s.id, name: s.name, role: s.role, customRoleId: s.customRoleId, maxDiscountPct: String(s.maxDiscountPct), commissionPct: String(s.commissionPct), canCancel: s.canCancel, canChangePrice: s.canChangePrice, active: s.active, pin: '', phone: s.phone }
    : blankStaff)
  return (
    <section className="panel setcard">
      <h3>Staff</h3>
      {node}
      {rows.map((s, i) => (
        <div className={i === 0 ? 'set first' : 'set'} key={s.id}>
          <span className="av">{s.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</span>
          <div className="g"><b>{s.name}</b><small>{s.roleName}{s.active ? '' : ' · Inactive'}</small></div>
          <button className="btn sm" onClick={() => open(s)}>Edit</button>
        </div>
      ))}
      <div className="setsave"><button className="btn" onClick={() => open()}>+ Add staff</button></div>
      <h4 className="setsub">Roles and access</h4>
      {roles.map((r, i) => (
        <div className={i === 0 ? 'set first' : 'set'} key={r.id}>
          <div className="g"><b>{r.name}</b><small>{menuFor(r.base, r.menus).filter((m) => m.id !== 'stickers').map((m) => m.label).join(', ')} · {r.people} {r.people === 1 ? 'person' : 'people'}</small></div>
          <button className="btn sm" onClick={() => setRoleEdit({ id: r.id, name: r.name, menus: r.menus })}>Edit</button>
          {!r.builtIn && <button className="btn sm" onClick={() => void run(() => window.api.settings.deleteRole(r.id)).then((x) => x && setRoles(x))}>Delete</button>}
        </div>
      ))}
      <div className="setsave"><button className="btn" onClick={() => setRoleEdit(blankRole())}>+ Create role</button></div>
      {roleEdit && <RoleModal form={roleEdit} onClose={() => setRoleEdit(null)} onSaved={(x) => { setRoles(x); setRoleEdit(null); load() }} />}
      {edit && <StaffModal form={edit} roles={roles} onClose={() => setEdit(null)} onSaved={(r) => { setRows(r); setEdit(null); load() }} />}
    </section>
  )
}

/* ---------- Devices & backup ---------- */

/** Windows "printers" that only save a file or open a program: a receipt sent there never comes out of a roll printer. */
const NOT_REAL = /onenote|pdf|xps|fax|virtual|anydesk|teamviewer/i

const mb = (n: number): string => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/** The backups kept on this PC: where they are, restore one (or a file you choose), change the folder. */
function LocalBackups({ info, onInfo, onClose }: { info: BackupInfo; onInfo: (i: BackupInfo) => void; onClose: () => void }) {
  const [folder, setFolder] = useState(info.folder)
  const [ask, setAsk] = useState<{ file?: string; label: string } | null>(null)
  const { run, setMsg, node } = useMsg()
  return (
    <Modal title="Backups on this PC" wide onClose={onClose}>
      {node}
      <div className="f"><label htmlFor="bk-f">Backup folder (a USB drive or second disk is safest)</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input id="bk-f" style={{ flex: 1 }} value={folder} onChange={(e) => setFolder(e.target.value)} />
          <button className="btn" disabled={folder === info.folder} onClick={() => void run(() => window.api.settings.saveBackupFolder(folder), 'Backup folder saved.').then((i) => i && onInfo(i))}>Save folder</button>
        </div></div>
      {info.list.length ? (
        <div className="tw"><table>
          <thead><tr><th>Backup file</th><th>When</th><th className="r">Size</th><th /></tr></thead>
          <tbody>{info.list.map((b) => (
            <tr key={b.file}><td className="mono" title={b.file}>{b.file.split(/[\\/]/).pop()}</td><td>{fmtDate(b.at)}</td><td className="r num">{mb(b.sizeBytes)}</td>
              <td><button className="btn sm" onClick={() => setAsk({ file: b.file, label: fmtDate(b.at) })}>Restore</button></td></tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty">No backup in this folder yet. Press Run now first.</div>}
      <div className="hint">Restoring replaces everything in the app with the backup, so use it only when needed.</div>
      <div className="mfoot"><button className="btn" onClick={() => setAsk({ label: 'a backup file you choose' })}>Restore from a file…</button><button className="btn p" onClick={onClose}>Close</button></div>
      {ask && (
        <Modal title="Restore this backup?" onClose={() => setAsk(null)}>
          <p style={{ margin: 0 }}>The app will be replaced with <b>{ask.label}</b>. Everything entered after that backup will be gone, except PINs and this PC's activation. A safety copy of the current data is taken first. Then the app reloads and you log in again.</p>
          <div className="mfoot">
            <button className="btn" onClick={() => setAsk(null)}>Keep current data</button>
            <button className="btn danger" onClick={() => { const a = ask; setAsk(null); void run(() => (a.file ? window.api.settings.restore(a.file) : window.api.settings.restoreFromFile())).then((x) => { if (x) setMsg({ ok: true, text: 'Restored. Reloading the app: log in again…' }) }) }}>Restore</button>
          </div>
        </Modal>
      )}
    </Modal>
  )
}

function DevicesCard({ all, setAll }: { all: AllSettings; setAll: (a: AllSettings) => void }) {
  const [receipt, setReceipt] = useState(all.printers.receipt)
  const [sticker, setSticker] = useState('')
  const [size, setSize] = useState('50x25')
  const [names, setNames] = useState<string[]>([])
  const [info, setInfo] = useState<BackupInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const { run, setMsg, node } = useMsg()
  useEffect(() => {
    void window.api.stickers.printers().then(setNames, () => undefined)
    void window.api.stickers.context().then((c) => { setSticker(c.printer); setSize(c.sizeId) }, () => undefined)
    void window.api.settings.backups().then(setInfo, () => undefined)
  }, [])
  const withCurrent = (cur: string) => (cur && !names.includes(cur) ? [cur, ...names] : names)
  const [autoPrint, setAutoPrint] = useState(() => localStorage.getItem(AUTO_PRINT_KEY) === '1')
  const saveReceipt = (v: string) => { setReceipt(v); void run(() => window.api.settings.savePrinters({ receipt: v, drawer: all.printers.drawer }), 'Receipt printer saved.').then((p) => p && setAll({ ...all, printers: p })) }
  const saveSticker = (v: string) => { setSticker(v); void run(() => window.api.stickers.savePrefs({ size, printer: v }), 'Sticker printer saved.') }
  const backup = () => { setBusy(true); void run(() => window.api.settings.backupNow(), 'Backup saved on this PC.').then((i) => { setBusy(false); if (i) setInfo(i) }) }
  const last = info?.list[0]
  const [cloudBusy, setCloudBusy] = useState(false)
  const [localOpen, setLocalOpen] = useState(false)
  const [cloudAsk, setCloudAsk] = useState<{ at: string; records: number } | null>(null)
  const cloud = () => {
    setCloudBusy(true)
    void run(() => window.api.settings.backupCloud()).then(async (c) => {
      setCloudBusy(false)
      if (!c) return
      const i = await window.api.settings.backups().catch(() => null)
      if (i) setInfo(i)
    })
  }
  const askRestore = () => void run(() => window.api.settings.cloudLatest()).then((c) => { if (c) setCloudAsk(c); else if (c === null) setMsg({ ok: false, text: 'There is no cloud backup of this shop yet.' }) })
  return (
    <section className="panel setcard">
      <h3>Devices & backup</h3>
      {node}
      <Set first title="Receipt printer" hint={receipt && NOT_REAL.test(receipt) ? 'Not a real printer: nothing prints on the roll' : 'Used for bills'}>
        <select className="fi sel" aria-label="Receipt printer" value={receipt} onChange={(e) => saveReceipt(e.target.value)}>
          <option value="">Not chosen</option>{withCurrent(receipt).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </Set>
      <Set title="Print receipt after payment" hint="The bill goes to the receipt printer as soon as it is saved">
        <Toggle on={autoPrint} label="Print receipt after payment" onClick={() => { const v = !autoPrint; setAutoPrint(v); localStorage.setItem(AUTO_PRINT_KEY, v ? '1' : '0') }} />
      </Set>
      <Set title="Sticker printer" hint="Used for barcode labels">
        <select className="fi sel" aria-label="Sticker printer" value={sticker} onChange={(e) => saveSticker(e.target.value)}>
          <option value="">Ask me every time</option>{withCurrent(sticker).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </Set>
      <Set title="Backup on this PC" hint={<>{last ? `Last backup ${fmtDate(last.at)}` : 'No backup yet'}{info && <><br />Saved in <span className="mono">{info.folder}</span></>}</>}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn sm" disabled={busy} onClick={backup}>{busy ? 'Backing up…' : 'Run now'}</button>
          <button className="btn sm" disabled={!info} onClick={() => setLocalOpen(true)}>Restore</button>
        </div>
      </Set>
      {localOpen && info && <LocalBackups info={info} onInfo={setInfo} onClose={() => setLocalOpen(false)} />}
      {info?.cloudEnabled && (
        <Set title="Cloud backup" hint={info.cloud ? `Last cloud backup ${fmtDate(info.cloud.at)} · ${info.cloud.records} records` : 'No cloud backup yet'}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn sm" disabled={cloudBusy} onClick={cloud}>{cloudBusy ? 'Uploading…' : 'Back up now'}</button>
            <button className="btn sm" disabled={cloudBusy} onClick={askRestore}>Restore</button>
          </div>
        </Set>
      )}
      {cloudAsk && (
        <Modal title="Restore from the MARS cloud?" onClose={() => setCloudAsk(null)}>
          <p style={{ margin: 0 }}>The app will be replaced with the cloud backup from <b>{fmtDate(cloudAsk.at)}</b>. Everything entered after that backup will be gone, except PINs and this PC's activation. A safety copy of the current data is saved on this PC first. Then the app reloads and you log in again.</p>
          <div className="mfoot">
            <button className="btn" onClick={() => setCloudAsk(null)}>Keep current data</button>
            <button className="btn danger" onClick={() => { setCloudAsk(null); setCloudBusy(true); void run(() => window.api.settings.restoreCloud(), 'Restored from the MARS cloud. Reloading the app: log in again…').then(() => setCloudBusy(false)) }}>Restore</button>
          </div>
        </Modal>
      )}
      <Set title={info?.cloudEnabled ? 'Online plan' : 'Works offline'} hint={info?.cloudEnabled ? 'Backed up to this PC and to the MARS cloud' : 'All data stays on this PC'}><span className="chip g">{info?.cloudEnabled ? 'Cloud + local' : 'Offline OK'}</span></Set>
    </section>
  )
}
