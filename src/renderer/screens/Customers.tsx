import { useEffect, useState } from 'react'
import { useFeature } from '../features'
import { autoDate, parseBirthDate, showBirthDate, toBirthInput } from '@shared/birthdate'
const FUTURE_MSG = 'A date in the future cannot be added.'
import { formatRupees } from '@shared/money'
import type { CelebrationDto, CustomerListRow, CustomerProfile, CustomerSaveInput, CustomerSizes } from '@shared/customers'
import { NO_SIZES, sizesText } from '@shared/customers'
import type { MenuId, StaffPublic } from '@shared/types'
import { cleanMobile } from '@shared/mobile'
import { MobileHint, Modal, useMsg } from '../ui'
import type { CSSProperties } from 'react'
import { Icon } from '../components/Icon'
import { Avatar, Thumb /* WHATSAPP-FUTURE: , Toggle */ } from '../components/Parts'
import type { BillDto } from '@shared/billing'

type Dlg = { t: 'form'; editing: CustomerProfile | null } | { t: 'delete' } | null

/** "98250 12345" */
const spaced = (m: string): string => (m.length === 10 ? `${m.slice(0, 5)} ${m.slice(5)}` : m)
const monthYear = (iso: string): string => new Date(iso).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })

export function Customers({ user, go }: { user: StaffPublic; go?: (v: MenuId, intent?: string) => void }) {
  const [rows, setRows] = useState<CustomerListRow[]>([])
  const [q, setQ] = useState('')
  const [selId, setSelId] = useState<string | null>(null)
  const [profile, setProfile] = useState<CustomerProfile | null>(null)
  const [today, setToday] = useState<CelebrationDto[]>([])
  const [shop, setShop] = useState('')
  const [dlg, setDlg] = useState<Dlg>(null)
  const [tick, setTick] = useState(0)
  const { run, attempt, setMsg, node } = useMsg()
  const canDelete = user.role === 'owner' || user.role === 'manager'

  useEffect(() => { let stale = false; void run(() => window.api.customers.list(q)).then((r) => { if (r && !stale) setRows(r) }); return () => { stale = true } }, [q, tick, run])
  useEffect(() => { void run(() => window.api.customers.today()).then((r) => r && setToday(r)) }, [tick, run])
  useEffect(() => { void window.api.app.info().then((i) => setShop(i.shopName), () => undefined) }, [])
  // coins for each row of the list (the list itself has no coins): read once per customer, in the background
  const [coins, setCoins] = useState<Record<string, number>>({})
  useEffect(() => {
    let stale = false
    const todo = rows.filter((r) => !(r.id in coins)).slice(0, 300)
    void (async () => {
      for (let i = 0; i < todo.length && !stale; i += 6) {
        const part = await Promise.all(todo.slice(i, i + 6).map((r) => window.api.customers.get(r.id).then((c) => [r.id, c.coins] as const, () => [r.id, 0] as const)))
        if (!stale) setCoins((m) => ({ ...m, ...Object.fromEntries(part) }))
      }
    })()
    return () => { stale = true }
  }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (profile) setCoins((m) => ({ ...m, [profile.id]: profile.coins })) }, [profile])
  // the first customer opens by itself, as in the design
  useEffect(() => { if (!selId && rows[0]) setSelId(rows[0].id) }, [rows, selId])
  useEffect(() => {
    if (!selId) return setProfile(null)
    void window.api.customers.get(selId).then(setProfile, () => { setSelId(null); setProfile(null) })
  }, [selId, tick])

/* WHATSAPP-FUTURE: birthday / anniversary wish message on WhatsApp
  const wish = (c: CelebrationDto) =>
    `https://wa.me/91${c.mobile}?text=${encodeURIComponent(`Dear ${c.name}, happy ${c.kind === 'birthday' ? 'birthday' : 'anniversary'} from all of us at ${shop}! Visit us this week for a special surprise.`)}`
*/

  async function remove() {
    if (!profile) return
    const ok = await attempt(() => window.api.customers.remove(profile.id))
    setDlg(null)
    if (ok) { setSelId(null); setTick((t) => t + 1); setMsg({ ok: true, text: 'Customer deleted. Their old bills are kept.' }) }
  }

  return (
    <>
      {node}
      {today.length > 0 && (
        <div className="card cele">
          <div className="hd"><h3>Today's birthdays and anniversaries ({today.length})</h3></div>
          {today.map((c) => (
            <div key={c.id + c.kind} className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <span><b>{c.name}</b> · {c.kind === 'birthday' ? 'Birthday' : 'Anniversary'} · {spaced(c.mobile)}</span>
              {/* WHATSAPP-FUTURE: Send wish on WhatsApp (needs offersConsent)
              {c.offersConsent
                ? <a className="btn sm" href={wish(c)} target="_blank" rel="noopener noreferrer">Send wish on WhatsApp</a>
                : <button className="btn sm" disabled title="This customer has not agreed to offers and wishes">No consent to send wishes</button>}
              */}
            </div>
          ))}
        </div>
      )}
      <div className="cgrid">
        <div className="cside">
          <div className="row" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
            <label className="search grow"><Icon name="srch" /><input id="cq2" aria-label="Search name or phone" placeholder="Name or phone…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <button className="btn p" onClick={() => setDlg({ t: 'form', editing: null })}><Icon name="plus" />Add</button>
          </div>
          {rows.length ? (
            <div className="clist">
              {rows.map((c, i) => (
                <button key={c.id} type="button" className="crow" aria-current={selId === c.id} style={{ '--i': Math.min(i, 12) } as CSSProperties} onClick={() => setSelId(c.id)}>
                  <Avatar name={c.name} size={40} />
                  <div className="grow"><b>{c.name}</b><div className="muted num" style={{ fontSize: 12 }}>{spaced(c.mobile)}</div></div>
                  <span className="chip acc">{c.id in coins ? `${coins[c.id]} coins` : `${c.visits} visit${c.visits === 1 ? '' : 's'}`}</span>
                </button>
              ))}
            </div>
          ) : <div className="empty">{q ? 'No customers match.' : 'No customers yet. Click "Add", or add one while billing.'}</div>}
        </div>
        <div className="card cdet" key={profile?.id ?? 'none'}>
          {profile ? <Detail p={profile} shop={shop} canDelete={canDelete} onBill={go ? () => go('billing', 'cust:' + profile.mobile) : undefined} onOpenBill={go ? (id) => go('bills', 'bill:' + id) : undefined}
            onEdit={() => setDlg({ t: 'form', editing: profile })} onDelete={() => setDlg({ t: 'delete' })} onSaved={() => setTick((t) => t + 1)} />
            : <div className="empty">Click a customer to see the profile.</div>}
        </div>
      </div>

      {dlg?.t === 'form' && (
        <CustomerForm editing={dlg.editing} onClose={() => setDlg(null)}
          onSaved={(c) => { setDlg(null); setSelId(c.id); setTick((t) => t + 1); setMsg({ ok: true, text: 'Customer saved.' }) }} />
      )}
      {dlg?.t === 'delete' && profile && (
        <Modal title="Delete this customer?" onClose={() => setDlg(null)}>
          <p style={{ margin: 0 }}>Name, mobile, birthday and sizes of {profile.name} are removed. Their old bills stay, shown as "Deleted customer".</p>
          <div className="mfoot"><button className="btn" onClick={() => setDlg(null)}>Keep</button><button className="btn danger" onClick={() => void remove()}>Delete</button></div>
        </Modal>
      )}
    </>
  )
}

/** The items of the customer's last bills (their own sales), newest first. */
interface Bought { key: string; billId: string; billNo: string; name: string; detail: string; price: number; qty: number; at: string }
function useBought(mobile: string): Bought[] | null {
  const [items, setItems] = useState<Bought[] | null>(null)
  useEffect(() => {
    let stale = false
    setItems(null)
    void (async () => {
      try {
        const bills = (await window.api.bills.list('all', mobile, 'paid')).filter((b) => b.type === 'sale').slice(0, 4)
        const details: BillDto[] = await Promise.all(bills.map((b) => window.api.bills.detail(b.id).then((d) => d.bill)))
        const out = details.flatMap((d) => d.lines.map((l, i) => ({ key: d.id + i, billId: d.id, billNo: d.no, name: l.name, detail: l.service ? '' : [l.colour, l.size].filter(Boolean).join(' · '), price: l.price, qty: l.qty, at: d.at })))
        if (!stale) setItems(out.slice(0, 6))
      } catch { if (!stale) setItems([]) }
    })()
    return () => { stale = true }
  }, [mobile])
  return items
}

/** The photo (or the type of item, for its drawing) of the products bought, by name, read once. */
function usePictures(names: string[]): Record<string, { src: string | null; kind: string }> {
  const [pictures, setPictures] = useState<Record<string, { src: string | null; kind: string }>>({})
  const key = [...new Set(names)].sort().join('|')
  useEffect(() => {
    if (!key) return
    let stale = false
    void window.api.catalogue.products().then(async (list) => {
      const want = new Set(key.split('|'))
      const found: Record<string, { src: string | null; kind: string }> = {}
      for (const pr of list.filter((x) => want.has(x.name))) {
        const ph = await window.api.catalogue.photos(pr.id).catch(() => [])
        found[pr.name] = { src: ph.find((x) => x.dataUrl)?.dataUrl ?? null, kind: pr.categoryIcon }
      }
      if (!stale) setPictures(found)
    }, () => undefined)
    return () => { stale = true }
  }, [key])
  return pictures
}

// WHATSAPP-FUTURE: `shop` and `onSaved` are used again by the WhatsApp offer and the offers switch
function Detail({ p, canDelete, onBill, onOpenBill, onEdit, onDelete }: { p: CustomerProfile; shop?: string; canDelete: boolean; onBill?: () => void; onOpenBill?: (billId: string) => void; onEdit: () => void; onDelete: () => void; onSaved?: () => void }) {
  const hasCoins = useFeature('coins')
  const sizes = sizesText(p.sizes)
  const bought = useBought(p.mobile)
  const pictures = usePictures((bought ?? []).map((x) => x.name))
  // WHATSAPP-FUTURE: const [busy, setBusy] = useState(false)
  const dates = [
    ...(p.birthday ? [{ kind: 'Birthday', when: showBirthDate(p.birthday) }] : []),
    ...(p.anniversary ? [{ kind: 'Anniversary', when: showBirthDate(p.anniversary) }] : [])
  ]
/* WHATSAPP-FUTURE: WhatsApp offer link and the offers switch on Upcoming (the same as the "offers and wishes" consent in Edit)
  const offer = p.offersConsent
    ? `https://wa.me/91${p.mobile}?text=${encodeURIComponent(`Dear ${p.name}, a special offer for you at ${shop}! Visit us this week.`)}`
    : null
  // The switch on a birthday / anniversary is the customer's offers and wishes on WhatsApp choice (the same as in Edit).
  async function setOffers(on: boolean) {
    setBusy(true)
    try {
      await window.api.customers.save({
        id: p.id, mobile: p.mobile, name: p.name, birthday: toBirthInput(p.birthday || null), anniversary: toBirthInput(p.anniversary || null),
        sizes: p.sizes, notes: p.notes, gstin: p.gstin, waConsent: p.waConsent, offersConsent: on
      })
      onSaved()
    } catch {
      // unchanged; Edit shows the reason
    }
    setBusy(false)
  }
*/
  return (
    <>
      <div className="row" style={{ alignItems: 'center', gap: 16, flexWrap: 'nowrap' }}>
        <Avatar name={p.name} size={76} />
        <div className="grow">
          <h2 className="cname">{p.name}</h2>
          <div className="muted csub">{spaced(p.mobile)}{dates[0] ? ` · ${dates[0].kind} ${dates[0].when}` : ''}</div>
        </div>
        {/* WHATSAPP-FUTURE: WhatsApp offer
        {offer
          ? <a className="btn" href={offer} target="_blank" rel="noopener noreferrer"><Icon name="wa" />WhatsApp offer</a>
          : <button className="btn" disabled title="This customer has not agreed to offers"><Icon name="wa" />WhatsApp offer</button>}
        */}
        {onBill && <button className="btn p" onClick={onBill}>Start bill</button>}
      </div>
      {p.due > 0 && <div className="banner">Unpaid: <b>{formatRupees(p.due)}</b>. Open the bill under Bills (Status: Unpaid) to receive it.</div>}
      <div className="stat3">
        <div><span className="muted">Total spent</span><b className="num">{formatRupees(p.spent)}</b></div>
        <div><span className="muted">Visits</span><b className="num">{p.visits}</b></div>
        {hasCoins && <div><span className="muted">Coins balance</span><b className="num">{p.coins}</b></div>}
      </div>

      <div>
        <h3 className="csec">Recent purchases</h3>
        {bought === null ? <div className="hint">Loading…</div> : bought.length
          ? bought.map((x) => (
            <div key={x.key} className="li cli">
              <Thumb src={pictures[x.name]?.src} kind={pictures[x.name]?.kind} colour={x.detail?.split(' · ')[0]} size={52} />
              <div className="t"><b>{x.name}</b><small>{formatRupees(x.price)} · {x.qty} pc{x.qty === 1 ? '' : 's'}{x.detail ? ` · ${x.detail}` : ''}</small></div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                <span className="chip">{monthYear(x.at)}</span>
                {onOpenBill ? <button type="button" className="btn sm" title="Open this bill" onClick={() => onOpenBill(x.billId)}>{x.billNo}</button> : <small className="muted">{x.billNo}</small>}
              </div>
            </div>
          ))
          : <div className="hint">No purchases yet.</div>}
      </div>

      {dates.length > 0 && (
        <div>
          <h3 className="csec">Upcoming</h3>
          {dates.map((d) => (
            <div key={d.kind} className="upc">
              <span className="upc-i"><Icon name="gift" size={24} /></span>
              <div className="grow"><b>{d.kind} {d.when}</b>{/* WHATSAPP-FUTURE: <small>Greeting + offer on WhatsApp{p.offersConsent ? '' : ' (off: customer has not agreed)'}</small> */}</div>
              {/* WHATSAPP-FUTURE: <Toggle on={p.offersConsent} label={`Greeting and offers on WhatsApp for ${p.name}`} onChange={(on) => { if (!busy) void setOffers(on) }} /> */}
            </div>
          ))}
        </div>
      )}

      <div className="cfoot">
        <span className="sub grow">
          {[sizes && `Sizes ${sizes}`, p.creditNotes > 0 && `Credit notes ${formatRupees(p.creditNotes)}`, p.gstin && `GSTIN ${p.gstin}`, p.notes && `Note: ${p.notes}`].filter(Boolean).join(' · ')}
        </span>
        <button className="btn sm" onClick={onEdit}>Edit</button>
        {canDelete && <button className="btn sm danger" onClick={onDelete}>Delete</button>}
      </div>
    </>
  )
}

const DATE_MSG = 'Not a real date. Use day-month-year, like 21-08-1990 (not in the future).'
const YEAR_MSG = 'Add the full year: DD-MM-YYYY, like 21-08-1990.'

/** Add / edit dialog, contact, birthday, anniversary, notes, GSTIN, consent. */
/** `mobile` pre-fills the number when adding from another screen (Billing, Alterations). */
export function CustomerForm({ editing, mobile, onClose, onSaved }: { editing: CustomerProfile | null; mobile?: string; onClose: () => void; onSaved: (c: CustomerProfile) => void }) {
  const [f, setF] = useState({
    mobile: editing?.mobile ?? mobile ?? '', name: editing?.name ?? '',
    birthday: toBirthInput(editing?.birthday ?? null), anniversary: toBirthInput(editing?.anniversary ?? null),
    sizes: { ...NO_SIZES, ...(editing?.sizes ?? {}) } as CustomerSizes,
    notes: editing?.notes ?? '', gstin: editing?.gstin ?? '',
    waConsent: editing?.waConsent ?? false, offersConsent: editing?.offersConsent ?? false
  })
  const [busy, setBusy] = useState(false)
  const { run, msg, setMsg } = useMsg()
  const text = (k: 'name' | 'notes') => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const date = (k: 'birthday' | 'anniversary') => (e: { target: { value: string } }) => setF({ ...f, [k]: autoDate(e.target.value) })
  // a customer saved before years were asked for may keep DD-MM as it is; anything new or changed needs DD-MM-YYYY
  const problem = (k: 'birthday' | 'anniversary'): string => {
    const v = f[k]
    if (!v) return ''
    if (v.length === 10) return parseBirthDate(v) !== null ? '' : parseBirthDate(v, new Date(2100, 0, 1)) !== null ? FUTURE_MSG : DATE_MSG
    if (v.length === 5 && v === toBirthInput(editing?.[k] ?? null)) return ''
    return YEAR_MSG
  }

  async function save() {
    const bad = problem('birthday') ? 'Birthday: ' + problem('birthday') : problem('anniversary') ? 'Anniversary: ' + problem('anniversary') : ''
    if (bad) return setMsg({ ok: false, text: bad })
    setBusy(true)
    const input: CustomerSaveInput = { ...f, id: editing?.id }
    const c = await run(() => window.api.customers.save(input))
    setBusy(false)
    if (c) onSaved(c)
  }

  return (
    <Modal title={editing ? 'Edit customer' : 'Add customer'} onClose={onClose}>
      <div className="f"><label htmlFor="cu-n">Name</label><input id="cu-n" autoFocus={!editing && !!mobile} value={f.name} onChange={text('name')} /></div>
      <div className="f"><label htmlFor="cu-m">Mobile</label><input id="cu-m" inputMode="numeric" maxLength={10} autoFocus={!editing && !mobile} placeholder="10-digit mobile" value={f.mobile} onChange={(e) => setF({ ...f, mobile: cleanMobile(e.target.value) })} /><MobileHint value={f.mobile} /></div>
      <div className="f"><label htmlFor="cu-b">Birthday / anniversary</label>
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <input id="cu-b" inputMode="numeric" maxLength={10} aria-label="Birthday (DD-MM-YYYY)" placeholder="Birthday, e.g. 12-06-1990" value={f.birthday} onChange={date('birthday')} />
          <input id="cu-a" inputMode="numeric" maxLength={10} aria-label="Anniversary (DD-MM-YYYY)" placeholder="Anniversary, e.g. 04-12-2015" value={f.anniversary} onChange={date('anniversary')} />
        </div>
        {f.birthday.length >= 5 && problem('birthday') && <div className="sub" role="alert" style={{ color: 'var(--bad)', fontWeight: 600 }}>{problem('birthday')}</div>}
        {f.anniversary.length >= 5 && problem('anniversary') && <div className="sub" role="alert" style={{ color: 'var(--bad)', fontWeight: 600 }}>{problem('anniversary')}</div>}
      </div>
      <details className="cmore" open={!!editing}>
        <summary>More details · notes, GSTIN</summary>
        {/* WHATSAPP-FUTURE: consent to WhatsApp bills, offers and wishes
        <label className="check"><input type="checkbox" checked={f.waConsent} onChange={(e) => setF({ ...f, waConsent: e.target.checked })} /> Send my bill on WhatsApp</label>
        <label className="check"><input type="checkbox" checked={f.offersConsent} onChange={(e) => setF({ ...f, offersConsent: e.target.checked })} /> Send me offers and birthday wishes</label>
        <span className="hint">Ask the customer and tick only if they agree. Saved with today's date and your name.</span>
        */}
        <div className="row">
          <div className="f"><label htmlFor="cu-no">Notes</label><input id="cu-no" value={f.notes} onChange={text('notes')} /></div>
          <div className="f"><label htmlFor="cu-g">GSTIN (business bills only)</label><input id="cu-g" maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></div>
        </div>
      </details>
      <div className="err" role="alert">{msg && !msg.ok ? msg.text : ''}</div>
      <button className="btn p lg block" disabled={busy} onClick={() => void save()}>Save customer</button>
    </Modal>
  )
}
