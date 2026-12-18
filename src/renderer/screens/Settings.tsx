import { useCallback, useEffect, useState } from 'react'
import { isReviewLink, REVIEW_HELP, reviewLinkProblem } from '@shared/review'
import { formatRupees, toPaise } from '@shared/money'
import type { AltContext, TailorDto } from '@shared/alterations'
import { GST_SCHEMES, ROLE_NAMES, baseForMenus, type AllSettings, type BackupInfo, type CustomRole, type StaffAdminRow } from '@shared/settings'
import { LABEL_SIZES } from '@shared/stickers'
import { menuFor, type GstScheme, type MenuId, type Role } from '@shared/types'
import { cleanMobile } from '@shared/mobile'
import { MobileHint, Modal, PinInput, fmtDate, num, useMsg } from '../ui'
import { LicenceTab } from './Licence'
import { AppearanceTab } from './Appearance'
import { NotInPlan, useFeature } from '../features'
import { shopErrors } from '@shared/shopValidation'
import { STATE_OPTIONS, stateForCode } from '@shared/states'

const TABS = [['look', 'Appearance'], ['shop', 'Shop'], ['gst', 'GST'], ['receipt', 'Receipt'], ['printers', 'Printers'], ['coins', 'Coins'], ['staff', 'Staff'], ['alter', 'Alterations'], ['backup', 'Backup'], ['help', 'Help'], ['licence', 'Licence']] as const
type Tab = (typeof TABS)[number][0]

const changed = (): void => { window.dispatchEvent(new Event('mars:settings-saved')) }

export function Settings() {
  const [tab, setTab] = useState<Tab>('shop')
  const hasCoins = useFeature('coins'), hasAlterations = useFeature('alterations')
  const [all, setAll] = useState<AllSettings | null>(null)
  const { run, node } = useMsg()
  useEffect(() => { void run(() => window.api.settings.get()).then((a) => a && setAll(a)) }, [run])
  return (
    <>
      <div className="head"><h1>Settings</h1></div>
      {node}
      <div className="set">
      <div className="stabs" role="tablist" aria-orientation="vertical">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>)}</div>
      <div className="panel" key={tab}>
        {tab === 'look' ? <AppearanceTab />
          : !all ? <div className="empty">Loading…</div>
          : tab === 'shop' ? <ShopTab all={all} onSaved={(shop) => { setAll({ ...all, shop }); changed() }} />
          : tab === 'gst' ? <GstTab value={all.gst} onSaved={(gst) => setAll({ ...all, gst })} />
          : tab === 'receipt' ? <ReceiptTab all={all} onSaved={(receipt) => setAll({ ...all, receipt })} />
          : tab === 'printers' ? <PrintersTab all={all} onSaved={(printers) => setAll({ ...all, printers })} />
          : tab === 'coins' ? (hasCoins ? <CoinsTab all={all} onSaved={(coins) => setAll({ ...all, coins })} /> : <NotInPlan feature="coins" />)
          : tab === 'staff' ? <StaffTab />
          : tab === 'alter' ? (hasAlterations ? <AlterTab /> : <NotInPlan feature="alterations" />)
          : tab === 'help' ? <HelpTab />
          : tab === 'licence' ? <LicenceTab />
          : <BackupTab />}
      </div>
      </div>
    </>
  )
}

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

/* ---------- receipt ---------- */

function ReceiptTab({ all, onSaved }: { all: AllSettings; onSaved: (r: AllSettings['receipt']) => void }) {
  const r = all.receipt
  const [f, setF] = useState({ footer: r.footer, policy: r.policy, review: r.review, returnDays: String(r.returnDays), creditNoteDays: String(r.creditNoteDays), width: r.width })
  const { run, node } = useMsg()
  const save = () => run(() => window.api.settings.saveReceipt({ ...f, returnDays: num(f.returnDays), creditNoteDays: num(f.creditNoteDays) }), 'Receipt settings saved.').then((v) => v && onSaved(v))
  return (
    <>
      {node}
      <div className="f"><label htmlFor="r-f">Footer line</label><input id="r-f" value={f.footer} onChange={(e) => setF({ ...f, footer: e.target.value })} /></div>
      <div className="f"><label htmlFor="r-p">Return policy text</label><input id="r-p" value={f.policy} onChange={(e) => setF({ ...f, policy: e.target.value })} /></div>
      <div className="f"><label htmlFor="r-l">Google review link (printed on the receipt)</label>
        <input id="r-l" value={f.review} placeholder="https://g.page/r/…/review" aria-describedby="r-l-h" onChange={(e) => setF({ ...f, review: e.target.value })} />
        <div id="r-l-h" className="row" style={{ alignItems: 'center', marginTop: 6 }}>
          {!f.review.trim() ? <span className="sub grow">Optional. Customers can scan or open it to review your shop on Google.</span>
            : reviewLinkProblem(f.review) ? <span className="sub grow" role="alert" style={{ color: 'var(--bad)', fontWeight: 700 }}>{reviewLinkProblem(f.review)}</span>
            : <span className="sub grow" style={{ color: 'var(--good)', fontWeight: 700 }}>✓ This looks like a Google review link.</span>}
          {isReviewLink(f.review) && <a className="btn sm" href={f.review.trim()} target="_blank" rel="noopener noreferrer">Test link</a>}
        </div>
        <details className="rvhelp">
          <summary>How to get my Google review link</summary>
          <ol>
            <li>Open <b>Google Business Profile</b> and sign in with the Google account that owns your shop's listing. No listing yet? Create one free (it takes a few minutes; Google may ask to verify the shop).</li>
            <li>Find your shop and choose <b>Get more reviews</b> (also called <b>Ask for reviews</b>).</li>
            <li>Press <b>Copy link</b>. It looks like <span className="mono">https://g.page/r/…/review</span>.</li>
            <li>Paste it in the box above and press <b>Save</b>. Then press <b>Test link</b>: your shop's Google review box should open.</li>
          </ol>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <a className="btn sm" href={REVIEW_HELP.business} target="_blank" rel="noopener noreferrer">Open Google Business Profile</a>
            <a className="btn sm" href={REVIEW_HELP.create} target="_blank" rel="noopener noreferrer">Create my shop listing</a>
            <a className="btn sm" href={REVIEW_HELP.reviews} target="_blank" rel="noopener noreferrer">Google's help page</a>
          </div>
          <div className="sub" style={{ marginTop: 6 }}>Only a Google link is accepted here. A Place ID or a link from another site is refused.</div>
        </details>
      </div>
      <div className="row">
        <div className="f"><label htmlFor="r-d">Return window (days)</label><input id="r-d" type="number" min="0" value={f.returnDays} onChange={(e) => setF({ ...f, returnDays: e.target.value })} /></div>
        <div className="f"><label htmlFor="r-c">Credit note valid (days)</label><input id="r-c" type="number" min="1" value={f.creditNoteDays} onChange={(e) => setF({ ...f, creditNoteDays: e.target.value })} /></div>
        <div className="f"><label htmlFor="r-w">Paper</label><select id="r-w" value={f.width} onChange={(e) => setF({ ...f, width: e.target.value as '80 mm' | '58 mm' })}><option>80 mm</option><option>58 mm</option></select></div>
      </div>
      <div className="hint">The return window and credit note days apply to new returns at once. The review QR and paper width are used when receipt printing is built.</div>
      <div><button className="btn p" onClick={() => void save()}>Save</button></div>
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

/* ---------- coins ---------- */

function CoinsTab({ all, onSaved }: { all: AllSettings; onSaved: (c: AllSettings['coins']) => void }) {
  const c = all.coins
  const [f, setF] = useState({ on: c.on, per: String(c.per), value: String(c.value), expiryMonths: String(c.expiryMonths), maxPct: String(c.maxPct) })
  const { run, node } = useMsg()
  const save = () => run(() => window.api.settings.saveCoins({ on: f.on, per: num(f.per), value: num(f.value), expiryMonths: num(f.expiryMonths), maxPct: num(f.maxPct) }), 'Coin settings saved.').then((v) => v && onSaved(v))
  return (
    <>
      {node}
      <label className="check"><input type="checkbox" checked={f.on} onChange={(e) => setF({ ...f, on: e.target.checked })} /> Coins on</label>
      <div className="row">
        <div className="f"><label htmlFor="co-p">1 coin for every ₹</label><input id="co-p" type="number" min="1" value={f.per} onChange={(e) => setF({ ...f, per: e.target.value })} /></div>
        <div className="f"><label htmlFor="co-v">1 coin is worth ₹</label><input id="co-v" type="number" min="0" step="0.5" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></div>
        <div className="f"><label htmlFor="co-e">Expire after (months)</label><input id="co-e" type="number" min="1" value={f.expiryMonths} onChange={(e) => setF({ ...f, expiryMonths: e.target.value })} /></div>
        <div className="f"><label htmlFor="co-m">Max use per bill (%)</label><input id="co-m" type="number" min="0" max="100" value={f.maxPct} onChange={(e) => setF({ ...f, maxPct: e.target.value })} /></div>
      </div>
      <div className="hint">Customers earn coins on every bill and spend them on a later bill as a discount before GST. Ask the CA how coins show on the GST bill before turning them on at the shop.</div>
      <div><button className="btn p" onClick={() => void save()}>Save</button></div>
    </>
  )
}

/* ---------- staff ---------- */

interface StaffForm { id?: string; name: string; role: Role; customRoleId: string | null; maxDiscountPct: string; commissionPct: string; canCancel: boolean; canChangePrice: boolean; active: boolean; pin: string; phone: string }
const blankStaff: StaffForm = { name: '', role: 'cashier', customRoleId: null, maxDiscountPct: '10', commissionPct: '1', canCancel: false, canChangePrice: false, active: true, pin: '', phone: '' }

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

interface RoleForm { id?: string; name: string; menus: MenuId[] }
/** Settings is the owner's alone, so it is not offered. */
const ROLE_SCREENS = menuFor('manager')
const blankRole = (): RoleForm => ({ name: '', menus: [] })

function RoleModal({ form, onClose, onSaved }: { form: RoleForm; onClose: () => void; onSaved: (r: CustomRole[]) => void }) {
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

function StaffModal({ form, roles, onClose, onSaved }: { form: StaffForm; roles: CustomRole[]; onClose: () => void; onSaved: (r: StaffAdminRow[]) => void }) {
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

/* ---------- alterations ---------- */

function AlterTab() {
  const [ctx, setCtx] = useState<AltContext | null>(null)
  const [tailors, setTailors] = useState<TailorDto[]>([])
  const [f, setF] = useState({ name: '', mobile: '', kind: 'In-house' as 'In-house' | 'Outside', rate: '60' })
  const [cfg, setCfg] = useState({ dueDays: '1', rate: '18', tagPrinter: 'sticker' as 'sticker' | 'receipt' })
  const [editT, setEditT] = useState<TailorDto | null>(null)
  const { run, node } = useMsg()
  const load = useCallback(async () => {
    const c = await run(() => window.api.alterations.context())
    if (!c) return
    setCtx(c); setTailors(c.tailors)
    setCfg({ dueDays: String(c.cfg.dueDays), rate: String(c.cfg.rate), tagPrinter: c.cfg.tagPrinter })
  }, [run])
  useEffect(() => { void load() }, [load])
  async function add() {
    const t = await run(() => window.api.alterations.saveTailor({ name: f.name, mobile: f.mobile, kind: f.kind, ratePerJob: toPaise(f.rate), active: true }), 'Tailor added.')
    if (t) { setTailors(t); setF({ ...f, name: '', mobile: '' }) }
  }
  if (!ctx) return <>{node}<div className="empty">Loading…</div></>
  return (
    <>
      {node}
      <h2>Tailors</h2>
      <div className="tw"><table>
        <thead><tr><th>Name</th><th>Mobile</th><th>Type</th><th className="r">Rate per job</th><th className="r">Open jobs</th></tr></thead>
        <tbody>{tailors.map((t) => (
          <tr key={t.id} className="click" style={{ cursor: 'pointer' }} title="Click to edit" onClick={() => setEditT(t)}><td>{t.name}{!t.active && <> <span className="chip muted">Inactive</span></>}</td><td className="mono">{t.mobile}</td><td>{t.kind}</td>
            <td className="r num">{formatRupees(t.ratePerJob)}</td><td className="r num">{t.openJobs}</td>
</tr>
        ))}</tbody>
      </table></div>
      <div className="row">
        <div className="f"><label htmlFor="tl-n">New tailor name</label><input id="tl-n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="f"><label htmlFor="tl-m">Mobile</label><input id="tl-m" inputMode="numeric" maxLength={10} value={f.mobile} onChange={(e) => setF({ ...f, mobile: cleanMobile(e.target.value) })} /><MobileHint value={f.mobile} /></div>
        <div className="f"><label htmlFor="tl-k">Type</label><select id="tl-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'In-house' | 'Outside' })}><option>In-house</option><option>Outside</option></select></div>
        <div className="f"><label htmlFor="tl-c">Rate per job ₹</label><input id="tl-c" type="number" min="0" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></div>
        <button className="btn" onClick={() => void add()}>Add tailor</button>
      </div>
      <div className="hint">Click a tailor to change the details or make the tailor inactive.</div>
      {editT && <TailorModal t={editT} onClose={() => setEditT(null)} onSaved={(l) => { setTailors(l); setEditT(null) }} />}
      <h2>Rules</h2>
      <div className="row">
        <div className="f"><label htmlFor="al-d">Default ready in (days, 1 = 24 hours)</label><input id="al-d" type="number" min="0" value={cfg.dueDays} onChange={(e) => setCfg({ ...cfg, dueDays: e.target.value })} /></div>
        <div className="f"><label htmlFor="al-r">GST on alteration charge %</label><input id="al-r" type="number" min="0" value={cfg.rate} onChange={(e) => setCfg({ ...cfg, rate: e.target.value })} /></div>
        <div className="f"><label htmlFor="al-p">Print tailor tag on</label>
          <select id="al-p" value={cfg.tagPrinter} onChange={(e) => setCfg({ ...cfg, tagPrinter: e.target.value as 'sticker' | 'receipt' })}>
            <option value="sticker">Sticker printer (50 × 50 mm label)</option><option value="receipt">Receipt printer (slip to pin on)</option></select></div>
      </div>
      <div className="hint">Confirm the GST rate and SAC code for alteration service with the CA. Each job keeps the rate it was made with.</div>
      <div><button className="btn p" onClick={() => void run(() => window.api.alterations.saveConfig({ dueDays: num(cfg.dueDays), rate: num(cfg.rate), tagPrinter: cfg.tagPrinter }), 'Alteration rules saved.')}>Save</button></div>
    </>
  )
}

function TailorModal({ t, onClose, onSaved }: { t: TailorDto; onClose: () => void; onSaved: (l: TailorDto[]) => void }) {
  const [f, setF] = useState({ name: t.name, mobile: t.mobile, kind: t.kind, rate: String(t.ratePerJob / 100), active: t.active })
  const { run, node } = useMsg()
  return (
    <Modal title="Edit tailor" onClose={onClose}>
      {node}
      <div className="row">
        <div className="f"><label htmlFor="te-n">Name</label><input id="te-n" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="f"><label htmlFor="te-m">Mobile</label><input id="te-m" inputMode="numeric" maxLength={10} value={f.mobile} onChange={(e) => setF({ ...f, mobile: cleanMobile(e.target.value) })} /><MobileHint value={f.mobile} /></div>
      </div>
      <div className="row">
        <div className="f"><label htmlFor="te-k">Type</label><select id="te-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'In-house' | 'Outside' })}><option>In-house</option><option>Outside</option></select></div>
        <div className="f"><label htmlFor="te-r">Rate per job ₹</label><input id="te-r" type="number" min="0" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></div>
      </div>
      <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active (shown when choosing a tailor)</label>
      <div className="mfoot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={() => void run(() => window.api.alterations.saveTailor({ id: t.id, name: f.name, mobile: f.mobile, kind: f.kind, ratePerJob: toPaise(f.rate), active: f.active })).then((l) => l && onSaved(l))}>Save</button>
      </div>
    </Modal>
  )
}

/* ---------- help: the error log ---------- */

function HelpTab() {
  const [s, setS] = useState<{ count: number; last: string | null } | null>(null)
  const { run, setMsg, node } = useMsg()
  const [open, setOpen] = useState<{ path: string; pw: string; text: string | null; err: string } | null>(null) // a saved report being opened
  const unlock = async () => {
    if (!open) return
    try { setOpen({ ...open, text: await window.api.log.readReport(open.path, open.pw), err: '' }) } catch (e) { setOpen({ ...open, err: e instanceof Error ? e.message : String(e) }) }
  }
  useEffect(() => {
    void run(() => window.api.log.summary()).then((x) => x && setS(x))
  }, [run])
  return (
    <>
      {node}
      <h2 style={{ marginTop: 0 }}>Problems and error reports</h2>
      <div className="hint" style={{ marginTop: 0 }}>
        When something goes wrong, the app writes a short note about it on this PC. It holds no customer names, mobile numbers or bill details.
        {' '}New notes are sent to MARS support automatically whenever the internet is connected, so the problem can be fixed before you call. They hold no customer names, mobile numbers or bill details. You can also save a report and send it yourself.
      </div>
      <div className="tot"><span>Notes kept (last 14 days)</span><b>{s ? s.count : '…'}</b><span>Latest</span><span>{s?.last ? fmtDate(s.last) : 'None'}</span></div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn p" onClick={() => void run(() => window.api.log.save()).then((p) => { if (p) setMsg({ ok: true, text: 'Report saved. Send it to MARS support.' }) })}>Save error report</button>
        <button className="btn" onClick={() => void run(() => window.api.log.openFolder())}>Open the notes folder</button>
        <button className="btn" onClick={() => void run(() => window.api.log.pickReport()).then((p) => { if (p) setOpen({ path: p, pw: '', text: null, err: '' }) })}>Open a saved report</button>
      </div>
      {open && (
        <Modal title={open.text === null ? 'Report password' : 'Error report'} wide={open.text !== null} onClose={() => setOpen(null)}>
          {open.text === null ? (
            <>
              <div className="f"><label htmlFor="rpw">Password</label><input id="rpw" type="password" autoFocus autoComplete="off" value={open.pw} onChange={(e) => setOpen({ ...open, pw: e.target.value, err: '' })} onKeyDown={(e) => { if (e.key === 'Enter') void unlock() }} /></div>
              <div className="err" role="alert">{open.err}</div>
              <div className="mfoot"><button className="btn" onClick={() => setOpen(null)}>Cancel</button><button className="btn p" disabled={!open.pw} onClick={() => void unlock()}>Open</button></div>
            </>
          ) : (
            <>
              <pre className="receipt" style={{ maxHeight: '60vh', overflow: 'auto', whiteSpace: 'pre-wrap' }}>{open.text}</pre>
              <div className="mfoot"><button className="btn p" onClick={() => setOpen(null)}>Close</button></div>
            </>
          )}
        </Modal>
      )}
    </>
  )
}

/* ---------- backup ---------- */

const mb = (n: number): string => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function BackupTab() {
  const [info, setInfo] = useState<BackupInfo | null>(null)
  const [folder, setFolder] = useState('')
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState<{ file?: string; label: string } | null>(null)
  const [del, setDel] = useState<{ file: string; label: string } | null>(null)
  const [pick, setPick] = useState(false) // "Back up now": on this PC or to the MARS cloud
  const [busyCloud, setBusyCloud] = useState(false)
  const [cloudAsk, setCloudAsk] = useState<{ at: string; records: number } | null>(null) // restore from the MARS cloud: the copy that would come back
  const { run, setMsg, node } = useMsg()
  const take = (i: BackupInfo) => { setInfo(i); setFolder(i.folder) }
  const backupLocal = () => { setBusy(true); void run(() => window.api.settings.backupNow(), 'Backup saved on this PC.').then((i) => { setBusy(false); if (i) take(i) }) }
  useEffect(() => { void run(() => window.api.settings.backups()).then((i) => i && take(i)) }, [run])
  if (!info) return <>{node}<div className="empty">Loading…</div></>
  const last = info.list[0]
  return (
    <>
      {node}
      <div className="f"><label htmlFor="bk-f">Backup folder (USB drive or second disk)</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input id="bk-f" style={{ flex: 1 }} value={folder} onChange={(e) => setFolder(e.target.value)} />
          <button className="btn" disabled={folder === info.folder} onClick={() => void run(() => window.api.settings.saveBackupFolder(folder), 'Backup folder saved.').then((i) => i && take(i))}>Save folder</button>
        </div>
        {info.isDefault && <div className="hint">This is the default folder on this PC. A copy on a USB drive or second disk protects you if this PC fails.</div>}
      </div>
      <div className="tot"><span>Last backup</span><b>{last ? fmtDate(last.at) : 'Never'}</b><span>Copies kept</span><span>{info.copies} of {info.keep}</span>{info.cloudEnabled && <><span>Last cloud backup</span><span>{info.cloud ? fmtDate(info.cloud.at) : 'Never'}</span>{info.cloud?.photos && info.cloud.photos.total > 0 && <><span>Product photos in the cloud</span><span>{info.cloud.photos.uploaded} of {info.cloud.photos.total}{info.cloud.photos.failed ? ' (some failed: back up again)' : ''}</span></>}</>}</div>
      <div style={{ display: 'flex', gap: 8 }}><button className="btn p" disabled={busy || busyCloud} onClick={() => info.cloudEnabled ? setPick(true) : backupLocal()}>{busy ? 'Backing up…' : busyCloud ? 'Uploading to cloud…' : 'Back up now'}</button><button className="btn" onClick={() => setAsk({ label: 'a backup file you choose' })}>Restore from backup file…</button>{info.cloudEnabled && <button className="btn" disabled={busyCloud} onClick={() => { setBusyCloud(true); void run(() => window.api.settings.cloudLatest()).then((c) => { setBusyCloud(false); if (c === null) setMsg({ ok: false, text: 'There is no cloud backup for this shop yet. Use "Back up now" → "Save to MARS cloud" first.' }); else if (c) setCloudAsk(c) }) }}>Restore from MARS cloud…</button>}</div>
      {info.list.length > 0 && (
        <div className="tw"><table>
          <thead><tr><th>Backup file</th><th>When</th><th className="r">Size</th><th /></tr></thead>
          <tbody>{info.list.map((b) => <tr key={b.file}><td className="mono">{b.file}</td><td>{fmtDate(b.at)}</td><td className="r num">{mb(b.sizeBytes)}</td><td><div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}><button className="btn sm" onClick={() => setAsk({ file: b.file, label: fmtDate(b.at) })}>Restore</button><button className="btn sm danger" onClick={() => setDel({ file: b.file, label: fmtDate(b.at) })}>Delete</button></div></td></tr>)}</tbody>
        </table></div>
      )}
      <div className="hint">Day end also backs up automatically. Restoring replaces everything in the app with the backup, so use it only when needed.</div>
      {ask && (
        <Modal title="Restore this backup?" onClose={() => setAsk(null)}>
          <p style={{ margin: 0 }}>The app will be replaced with <b>{ask.label}</b>. Everything entered after that backup will be gone, except PINs and this PC's activation: everyone keeps the PIN they use today and the app stays activated. A safety copy of the current data is taken first. Then the app reloads and you log in again.</p>
          <div className="mfoot">
            <button className="btn" onClick={() => setAsk(null)}>Keep current data</button>
            <button className="btn danger" onClick={() => { const a = ask; setAsk(null); void run(() => (a.file ? window.api.settings.restore(a.file) : window.api.settings.restoreFromFile())).then((r) => { if (r) setMsg({ ok: true, text: 'Restored. Reloading the app: log in again…' }) }) }}>Restore</button>
          </div>
        </Modal>
      )}
      {pick && (
        <Modal title="Where should the backup go?" onClose={() => setPick(false)}>
          <div style={{ display: 'grid', gap: 10 }}>
            <button className="radio-card" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => { setPick(false); backupLocal() }}>
              <span><b>Save on this PC</b><br /><span className="sub">A copy of the database in the backup folder above. Works without internet.</span></span>
            </button>
            <button className="radio-card" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => {
              setPick(false); setBusyCloud(true)
              void run(() => window.api.settings.backupCloud()).then(async (c) => {
                setBusyCloud(false)
                if (!c) return
                const i = await window.api.settings.backups().catch(() => null)
                if (i) take(i)
                const ph = c.photos
                setMsg({
                  ok: !ph?.failed,
                  text: 'Your data is backed up safely to the MARS cloud.' + (ph?.failed ? ' Some product photos could not be saved, so try again later.' : '') + (ph?.note ? ` ${ph.note}` : '')
                })
              })
            }}>
              <span><b>Save to MARS cloud</b><br /><span className="sub">Uploads all the shop's data, with your shop id on every record, and the product photos. Needs internet. PINs and the licence are never uploaded.</span></span>
            </button>
          </div>
          <div className="mfoot"><button className="btn" onClick={() => setPick(false)}>Cancel</button></div>
        </Modal>
      )}
      {cloudAsk && (
        <Modal title="Restore from the MARS cloud?" onClose={() => setCloudAsk(null)}>
          <p style={{ margin: 0 }}>The app will be replaced with the cloud backup from <b>{fmtDate(cloudAsk.at)}</b>. Everything entered after that backup will be gone, except PINs and this PC's activation: everyone keeps the PIN they use today and the app stays activated. A safety copy of the current data is saved on this PC first. Then the app reloads and you log in again.</p>
          <div className="mfoot">
            <button className="btn" onClick={() => setCloudAsk(null)}>Keep current data</button>
            <button className="btn danger" onClick={() => { setCloudAsk(null); setBusyCloud(true); setMsg({ ok: true, text: 'Downloading the cloud backup…' }); void run(() => window.api.settings.restoreCloud()).then((r) => { setBusyCloud(false); if (r) setMsg({ ok: true, text: 'Restored from the MARS cloud. Reloading the app: log in again…' }) }) }}>Restore</button>
          </div>
        </Modal>
      )}
      {del && (
        <Modal title="Delete this backup?" onClose={() => setDel(null)}>
          <p style={{ margin: 0 }}>The backup from <b>{del.label}</b> will be deleted from this PC and cannot be used to restore any more. Your current data is not changed.</p>
          <p className="mono" style={{ margin: '8px 0 0', fontSize: 12, wordBreak: 'break-all', color: 'var(--muted)' }}>{del.file}</p>
          <div className="mfoot">
            <button className="btn" onClick={() => setDel(null)}>Keep it</button>
            <button className="btn danger" onClick={() => { const f = del.file; setDel(null); void run(() => window.api.settings.deleteBackup(f), 'Backup deleted.').then((i) => i && take(i)) }}>Delete</button>
          </div>
        </Modal>
      )}
    </>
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
