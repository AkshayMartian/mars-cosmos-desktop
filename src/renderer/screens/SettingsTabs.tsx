import { useCallback, useEffect, useState } from 'react'
import { GST_SCHEMES, ROLE_NAMES, baseForMenus, type AllSettings, type CustomRole, type StaffAdminRow } from '@shared/settings'
import { LABEL_SIZES } from '@shared/stickers'
import { menuFor, type GstScheme, type MenuId, type Role } from '@shared/types'
import { cleanMobile } from '@shared/mobile'
import { MobileHint, Modal, PinInput, num, useMsg } from '../ui'
import { shopErrors } from '@shared/shopValidation'
import { STATE_OPTIONS, stateForCode } from '@shared/states'

/** The shop, GST, printer and staff forms, used by the first-run setup. The Settings page has its own simpler cards. */
/* ---------- shop ---------- */

export function ShopTab({ all, onSaved }: { all: AllSettings; onSaved: (s: AllSettings['shop']) => void }) {
  const [f, setF] = useState(all.shop)
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const { run, node } = useMsg()
  const errs = shopErrors(f)
  const set = (k: keyof typeof f, fix: (v: string) => string = (v) => v) => (e: { target: { value: string } }) => setF({ ...f, [k]: fix(e.target.value) })
  const touch = (k: keyof typeof f) => () => setTouched({ ...touched, [k]: true })
  // an error shows once the box was left, or at once while something is typed (the name only after it was left)
  const err = (k: keyof typeof f) => (errs[k] && (touched[k] || (k !== 'name' && f[k])) ? <div role="alert" style={{ color: 'var(--bad)', fontWeight: 600, fontSize: 13 }}>{errs[k]}</div> : null)
  const bad = (k: keyof typeof f) => !!errs[k] && (!!touched[k] || (k !== 'name' && !!f[k]))
  const invalid = Object.keys(errs).length > 0
  return (
    <>
      {node}
      <div className="row">
        <div className="f"><label htmlFor="s-n">Shop name *</label><input id="s-n" maxLength={80} aria-invalid={bad('name')} value={f.name} onChange={set('name')} onBlur={touch('name')} /></div>
        <div className="f"><label htmlFor="s-p">Phone</label><input id="s-p" inputMode="numeric" placeholder="10-digit mobile number" aria-invalid={bad('phone')} value={f.phone} onChange={set('phone', cleanMobile)} onBlur={touch('phone')} /></div>
      </div>
      {(err('name') || err('phone')) && <div className="row"><div className="f">{err('name')}</div><div className="f">{err('phone')}</div></div>}
      <div className="f"><label htmlFor="s-a">Address</label><input id="s-a" maxLength={200} aria-invalid={bad('address')} value={f.address} onChange={set('address')} onBlur={touch('address')} />{err('address')}</div>
      <div className="row">
        <div className="f"><label htmlFor="s-g">GSTIN</label><input id="s-g" className="mono" maxLength={15} placeholder="24AAAAA1111A1Z5" autoComplete="off" spellCheck={false} aria-invalid={bad('gstin')} value={f.gstin} onChange={(e) => { const g = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); setF({ ...f, gstin: g, state: f.state || (g.length >= 2 ? stateForCode(g.slice(0, 2)) : '') }) }} onBlur={touch('gstin')} /></div>
        <div className="f"><label htmlFor="s-s">State</label><select id="s-s" aria-invalid={bad('state')} value={f.state} onChange={set('state')} onBlur={touch('state')}>
          <option value="">Select state</option>
          {f.state && !STATE_OPTIONS.includes(f.state) && <option value={f.state}>{f.state} (choose from the list)</option>}
          {STATE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
        </select></div>
      </div>
      {(err('gstin') || err('state')) && <div className="row"><div className="f">{err('gstin')}</div><div className="f">{err('state')}</div></div>}
      <div><button className="btn p" disabled={invalid} title={invalid ? 'Fix the highlighted fields first' : undefined} onClick={() => void run(() => window.api.settings.saveShop(f), 'Shop details saved.').then((s) => s && onSaved(s))}>Save</button></div>
    </>
  )
}

/* ---------- GST ---------- */

export function GstTab({ value, onSaved }: { value: GstScheme; onSaved: (g: GstScheme) => void }) {
  const { run, node } = useMsg()
  return (
    <>
      {node}
      {GST_SCHEMES.map((g) => (
        <label key={g.id} className="radio-card"><input type="radio" name="gst" checked={value === g.id} onChange={() => void run(() => window.api.settings.saveGst(g.id), 'GST type saved. New bills use it.').then((v) => v && onSaved(v))} />
          <span><b>{g.name}</b><br /><span className="sub">{g.text}</span></span></label>
      ))}
      <div className="hint">Clothing: 5% up to ₹2,500 per piece, 18% above. Belts, watches, goggles, wallets: fixed rate from the category. Old bills keep the GST they were made with.</div>
    </>
  )
}

/* ---------- printers ---------- */

/** Windows "printers" that only save a file or open a program: a receipt sent there never comes out of a roll printer. */
const NOT_REAL = /onenote|pdf|xps|fax|virtual|anydesk|teamviewer/i

export function PrintersTab({ all, onSaved }: { all: AllSettings; onSaved: (p: AllSettings['printers']) => void }) {
  const [receipt, setReceipt] = useState(all.printers.receipt)
  const [drawer, setDrawer] = useState(all.printers.drawer)
  const [sticker, setSticker] = useState('')
  const [size, setSize] = useState('50x25')
  const [names, setNames] = useState<string[]>([])
  const { run, node } = useMsg()
  useEffect(() => {
    void window.api.stickers.printers().then(setNames, () => undefined)
    void window.api.stickers.context().then((c) => { setSticker(c.printer); setSize(c.sizeId) }, () => undefined)
  }, [])
  const withCurrent = (cur: string) => (cur && !names.includes(cur) ? [cur, ...names] : names)
  async function save() {
    const p = await run(() => window.api.settings.savePrinters({ receipt, drawer }))
    if (!p) return
    const c = await run(() => window.api.stickers.savePrefs({ size, printer: sticker }), 'Printer settings saved.')
    if (c) onSaved(p)
  }
  async function saveThen(fn: () => Promise<void>, ok: string) {
    const p = await run(() => window.api.settings.savePrinters({ receipt, drawer }))
    if (!p) return
    const c = await run(() => window.api.stickers.savePrefs({ size, printer: sticker }))
    if (!c) return
    onSaved(p)
    await run(fn, ok)
  }
  return (
    <>
      {node}
      <div className="row">
        <div className="f" style={{ flex: 1 }}><label htmlFor="pr-r">Receipt printer</label>
          <select id="pr-r" value={receipt} onChange={(e) => setReceipt(e.target.value)}><option value="">Not chosen</option>{withCurrent(receipt).map((n) => <option key={n} value={n}>{n}{NOT_REAL.test(n) ? ' (not a real printer)' : ''}</option>)}</select></div>
        <button className="btn" onClick={() => void saveThen(() => window.api.print.testReceipt(), 'Test receipt sent.')}>Test receipt</button>
      </div>
      {receipt && NOT_REAL.test(receipt) && <div className="banner">"{receipt}" is not a real printer: it saves a file or opens another program, so nothing prints on your receipt roll. Choose your receipt printer{names.find((n) => !NOT_REAL.test(n) && /80|58|pos|thermal|receipt|tvs|epson/i.test(n)) ? <> (for example <b>{names.find((n) => !NOT_REAL.test(n) && /80|58|pos|thermal|receipt|tvs|epson/i.test(n))}</b>)</> : null}.</div>}
      <div className="row">
        <div className="f" style={{ flex: 1 }}><label htmlFor="pr-s">Sticker printer</label>
          <select id="pr-s" value={sticker} onChange={(e) => setSticker(e.target.value)}><option value="">Ask me every time (print dialog)</option>{withCurrent(sticker).map((n) => <option key={n} value={n}>{n}</option>)}</select></div>
        <div className="f" style={{ flex: 1 }}><label htmlFor="pr-z">Sticker size</label>
          <select id="pr-z" value={size} onChange={(e) => setSize(e.target.value)}>{LABEL_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        <button className="btn" onClick={() => void saveThen(() => window.api.print.testSticker(), 'Test sticker sent.')}>Test sticker</button>
      </div>
      <label className="check"><input type="checkbox" checked={drawer} onChange={(e) => setDrawer(e.target.checked)} /> Open cash drawer on cash payment</label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn p" onClick={() => void save()}>Save</button>
        <button className="btn" onClick={() => void saveThen(() => window.api.print.openDrawer(), 'Drawer signal sent.')}>Open drawer now</button>
      </div>
      <div className="hint">The lists show the printers installed in Windows. The test buttons save your choice first. The drawer opens through the receipt printer: set that printer's Windows driver to open the drawer when a job prints.</div>
    </>
  )
}

/* ---------- staff ---------- */

export interface StaffForm { id?: string; name: string; role: Role; customRoleId: string | null; maxDiscountPct: string; commissionPct: string; canCancel: boolean; canChangePrice: boolean; active: boolean; pin: string; phone: string }
export const blankStaff: StaffForm = { name: '', role: 'cashier', customRoleId: null, maxDiscountPct: '10', commissionPct: '1', canCancel: false, canChangePrice: false, active: true, pin: '', phone: '' }

export function StaffTab() {
  const [rows, setRows] = useState<StaffAdminRow[]>([])
  const [edit, setEdit] = useState<StaffForm | null>(null)
  const [roles, setRoles] = useState<CustomRole[]>([])
  const [roleEdit, setRoleEdit] = useState<RoleForm | null>(null)
  const { run, node } = useMsg()
  const load = useCallback(() => {
    void run(() => Promise.all([window.api.settings.staff(), window.api.settings.roles()])).then((r) => { if (r) { setRows(r[0]); setRoles(r[1]) } })
  }, [run])
  useEffect(load, [load])
  const open = (s?: StaffAdminRow) => setEdit(s
    ? { id: s.id, name: s.name, role: s.role, customRoleId: s.customRoleId, maxDiscountPct: String(s.maxDiscountPct), commissionPct: String(s.commissionPct), canCancel: s.canCancel, canChangePrice: s.canChangePrice, active: s.active, pin: '', phone: s.phone }
    : blankStaff)
  return (
    <>
      {node}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn" onClick={() => setRoleEdit(blankRole())}>+ Create role</button></div>
      <div className="tw"><table>
        <thead><tr><th>Name</th><th>Role</th><th className="r">Max discount</th><th className="r">Commission</th><th>Change price</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((s) => (
          <tr key={s.id}><td>{s.name}</td><td>{s.roleName}</td><td className="r num">{s.maxDiscountPct}%</td><td className="r num">{s.commissionPct}%</td>
            <td>{s.canChangePrice ? 'Yes' : 'No'}</td>
            <td>{s.active ? <span className="chip good">Active</span> : <span className="chip muted">Inactive</span>}</td>
            <td><button className="btn sm" onClick={() => open(s)}>Edit</button></td></tr>
        ))}</tbody>
      </table></div>
      <div><button className="btn p" onClick={() => open()}>+ Add staff</button></div>
      <h3>Roles</h3>
      <div className="tw"><table aria-label="Roles">
        <thead><tr><th>Role</th><th>Screens</th><th className="r">People</th><th /></tr></thead>
        <tbody>{roles.map((r) => (
          <tr key={r.id}><td>{r.name}</td>
            <td>{menuFor(r.base, r.menus).map((m) => m.label).join(', ')}</td><td className="r num">{r.people}</td>
            <td style={{ whiteSpace: 'nowrap' }}>
              <button className="btn sm" onClick={() => setRoleEdit({ id: r.id, name: r.name, menus: r.menus })}>Edit</button>
              {!r.builtIn && <>{' '}<button className="btn sm" onClick={() => void run(() => window.api.settings.deleteRole(r.id)).then((x) => x && setRoles(x))}>Delete</button></>}
            </td></tr>
        ))}</tbody>
      </table></div>
      <RecoveryCode />
      {edit && <StaffModal form={edit} roles={roles} onClose={() => setEdit(null)} onSaved={(r) => { setRows(r); setEdit(null); load() }} />}
      {roleEdit && <RoleModal form={roleEdit} onClose={() => setRoleEdit(null)} onSaved={(r) => { setRoles(r); setRoleEdit(null); load() }} />}
    </>
  )
}

export interface RoleForm { id?: string; name: string; menus: MenuId[] }
/** Settings is the owner's alone, so it is not offered. */
const ROLE_SCREENS = menuFor('manager').filter((m) => m.id !== 'stickers')
export const blankRole = (): RoleForm => ({ name: '', menus: [] })

export function RoleModal({ form, onClose, onSaved }: { form: RoleForm; onClose: () => void; onSaved: (r: CustomRole[]) => void }) {
  const [f, setF] = useState(form)
  const { run, node } = useMsg()
  const tick = (id: MenuId, on: boolean) => setF({ ...f, menus: on ? [...f.menus, id] : f.menus.filter((x) => x !== id) })
  return (
    <Modal title={f.id ? 'Edit role' : 'Create role'} onClose={onClose}>
      {node}
      <div className="f"><label htmlFor="rl-n">Role name *</label><input id="rl-n" autoFocus maxLength={40} placeholder="e.g. Floor supervisor" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <legend className="sub">Screens this role can open *</legend>
        {ROLE_SCREENS.map((m) => <label className="check" key={m.id}><input type="checkbox" checked={f.menus.includes(m.id)} onChange={(e) => tick(m.id, e.target.checked)} /> {m.label}</label>)}
      </fieldset>
      {f.id !== 'manager' && baseForMenus(f.menus, f.id) === 'manager' && <p className="hint">These screens give this role manager permissions, such as approving big discounts.</p>}
      <div className="mfoot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={() => void run(() => window.api.settings.saveRole(f)).then((r) => r && onSaved(r))}>Save role</button>
      </div>
    </Modal>
  )
}

export function StaffModal({ form, roles, onClose, onSaved }: { form: StaffForm; roles: CustomRole[]; onClose: () => void; onSaved: (r: StaffAdminRow[]) => void }) {
  const [f, setF] = useState(form)
  const [newPin, setNewPin] = useState<string | null>(null)
  const { run, node } = useMsg()
  const isOwner = f.role === 'owner'
  const save = () => run(() => window.api.settings.saveStaff({
    id: f.id, name: f.name, role: f.role, customRoleId: f.customRoleId, maxDiscountPct: num(f.maxDiscountPct), commissionPct: num(f.commissionPct),
    canCancel: f.canCancel, canChangePrice: f.canChangePrice, active: f.active, pin: f.pin, phone: f.phone
  })).then((r) => r && onSaved(r))
  return (
    <Modal title={f.id ? 'Edit staff' : 'Add staff'} onClose={onClose}>
      {node}
      <div className="row">
        <div className="f"><label htmlFor="st-n">Name *</label><input id="st-n" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="f"><label htmlFor="st-r">Role</label>
          <select id="st-r" disabled={isOwner} value={f.customRoleId ?? f.role} onChange={(e) => {
            const own = roles.find((r) => r.id === e.target.value)
            setF({ ...f, role: own ? own.base : e.target.value as Role, customRoleId: own?.id ?? null })
          }}>
            {isOwner
              ? <option value="owner">{ROLE_NAMES.owner}</option>
              : roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
      </div>
      <div className="f"><label htmlFor="st-ph">Mobile, for the receipt *</label><input id="st-ph" inputMode="numeric" maxLength={10} placeholder="10 digits" required value={f.phone} onChange={(e) => setF({ ...f, phone: cleanMobile(e.target.value) })} /><MobileHint value={f.phone} /></div>
      <div className="row">
        <div className="f"><label htmlFor="st-d">Max discount %</label><input id="st-d" type="number" min="0" max="100" value={f.maxDiscountPct} onChange={(e) => setF({ ...f, maxDiscountPct: e.target.value })} /></div>
        <div className="f"><label htmlFor="st-cm">Commission %</label><input id="st-cm" type="number" min="0" max="100" step="0.5" value={f.commissionPct} onChange={(e) => setF({ ...f, commissionPct: e.target.value })} /></div>
      </div>
      <label className="check"><input type="checkbox" checked={f.canChangePrice} onChange={(e) => setF({ ...f, canChangePrice: e.target.checked })} /> Can change price</label>
      <label className="check"><input type="checkbox" disabled={isOwner} checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
      {!f.id && <div className="f"><label htmlFor="st-pin">PIN (4 digits) *</label><PinInput id="st-pin" value={f.pin} onChange={(pin) => setF({ ...f, pin })} /></div>}
      {f.id && newPin !== null && (
        <div className="f"><label htmlFor="st-np">New PIN (4 digits)</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <PinInput id="st-np" autoFocus value={newPin} onChange={setNewPin} />
            <button className="btn" onClick={() => void run(() => window.api.settings.setPin(f.id!, newPin), 'PIN changed.').then(() => setNewPin(null))}>Set PIN</button>
          </div></div>
      )}
      <div className="mfoot">
        {f.id && newPin === null && <button className="btn" onClick={() => setNewPin('')}>Change PIN</button>}
        <button className="btn" onClick={onClose}>Cancel</button><button className="btn p" onClick={() => void save()}>Save</button>
      </div>
    </Modal>
  )
}

/** The owner's way back in if the owner PIN is forgotten: a code written down once and kept somewhere safe. */
function RecoveryCode() {
  const [isSet, setIsSet] = useState<boolean | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const { run, node } = useMsg()
  useEffect(() => { void window.api.app.info().then((i) => setIsSet(i.recoveryCodeSet)) }, [])
  const make = async () => {
    const c = await run(() => window.api.settings.recoveryCode())
    if (c) { setCode(c); setIsSet(true); window.dispatchEvent(new Event('mars:settings-saved')) }
  }
  return (
    <div className="panel" style={{ marginTop: 16 }}>
      <h3 style={{ margin: 0 }}>Forgot-PIN recovery code</h3>
      <p className="hint">If the owner forgets their PIN, this code lets them set a new one from the login screen. It is shown once, so write it down and keep it somewhere safe (not on this computer).</p>
      {node}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        {isSet === null ? null : isSet ? <span className="chip good" style={{ alignSelf: 'center' }}>Code made</span> : <span className="chip warn" style={{ alignSelf: 'center' }}>No code yet</span>}
        <button className="btn" onClick={() => void make()}>{isSet ? 'Make a new code' : 'Make the code'}</button>
      </div>
      {code && (
        <Modal title="Your recovery code" onClose={() => setCode(null)}>
          <div className="banner" style={{ fontSize: 26, letterSpacing: 3, textAlign: 'center', fontFamily: 'var(--mono, monospace)' }}>{code}</div>
          <p className="hint">Write this down now. It will not be shown again, and making a new code cancels this one. Using it once also uses it up.</p>
          <div className="mfoot"><button className="btn p" onClick={() => setCode(null)}>I have written it down</button></div>
        </Modal>
      )}
    </div>
  )
}
