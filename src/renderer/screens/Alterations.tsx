import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { Pills, Thumb } from '../components/Parts'
import { Icon } from '../components/Icon'
import { formatRupees, toPaise } from '@shared/money'
import {
  ALT_NEXT, ALT_STATUS, ALT_WORKS, altDue, readyMessage, type AltContext, type AltJobDto, type AltKpis, type GarmentChoice, type TailorDto
} from '@shared/alterations'
import type { CustomerDto, PayMode } from '@shared/billing'
import type { StaffPublic } from '@shared/types'
import { cleanMobile, isIndianMobile } from '@shared/mobile'
import { MobileHint, Modal, useMsg } from '../ui'
import { CustomerBox } from '../CustomerBox'
import { altFormCommon, altFormError, emptyAltForm, TagModal, type AltForm } from './AlterationForm'
import { CustomerModal, OpeningModal, ReceiptModal } from './Billing'
import type { BillDto, BillingContext } from '@shared/billing'

type Tab = 'open' | 'late' | 'delivered'
const TABS = [['open', 'Open'], ['late', 'Late'], ['delivered', 'Delivered']] as const

type Dlg =
  | { t: 'new' }
  | { t: 'tag'; jobs: AltJobDto[] }
  | { t: 'wa'; job: AltJobDto }
  | { t: 'pay'; job: AltJobDto }
  | { t: 'tailors' }
  | { t: 'receipt'; bill: BillDto; ctx: BillingContext }
  | null

const announce = () => window.dispatchEvent(new Event('mars:sale-saved'))

export function Alterations(_props: { user: StaffPublic }) {
  const [ctx, setCtx] = useState<AltContext | null>(null)
  const [jobs, setJobs] = useState<AltJobDto[] | null>(null)
  const [kpis, setKpis] = useState<AltKpis>({ open: 0, dueToday: 0, late: 0, waiting: 0 })
  // garment photos: the item's product photo when the item name is a product of the shop
  const [photos, setPhotos] = useState<Record<string, string | null>>({})
  useEffect(() => {
    void window.api.catalogue.products().then(async (list) => {
      const out: Record<string, string | null> = {}
      for (const pr of list) {
        const ph = await window.api.catalogue.photos(pr.id).catch(() => [])
        out[pr.name] = ph.find((x) => x.dataUrl)?.dataUrl ?? null
      }
      setPhotos(out)
    }, () => undefined)
  }, [])
  const photoOf = (item: string): string | null => photos[item.split(' · ')[0] ?? item] ?? null
  const [tab, setTab] = useState<Tab>('open')
  const [q, setQ] = useState('')
  const [dlg, setDlg] = useState<Dlg>(null)
  const { run, setMsg, node } = useMsg()

  const loadSeq = useRef(0)
  const load = useCallback(async () => {
    const mine = ++loadSeq.current // an older, slower search must not replace a newer one
    const r = await run(() => window.api.alterations.list(q))
    if (r && mine === loadSeq.current) { setJobs(r.jobs); setKpis(r.kpis) }
  }, [run, q])
  const loadCtx = useCallback(() => run(() => window.api.alterations.context()).then((c) => c && setCtx(c)), [run])
  useEffect(() => { void load() }, [load])
  useEffect(() => { void loadCtx() }, [loadCtx])

  const shown = (jobs ?? []).filter((j) => {
    if (tab === 'open') return !['delivered', 'cancelled'].includes(j.status)
    if (tab === 'late') return j.late
    return j.status === tab
  })

  async function next(j: AltJobDto) {
    if (j.status === 'ready' && j.charge > 0 && !j.paid) return setDlg({ t: 'pay', job: j })
    const r = await run(() => window.api.alterations.advance(j.id))
    if (!r) return
    void load()
    if (r.status === 'with_tailor') setMsg({ ok: true, text: `${r.no} sent to ${r.tailorName}.` })
    else if (r.status === 'ready') setDlg({ t: 'wa', job: r })
    else setMsg({ ok: true, text: `${r.no} handed over.` })
  }

  return (
    <>
      <div className="row abar">
        <span className="muted grow">Track garments sent to the tailor. Each gets a tag number printed on a sticker.</span>
        <label className="search" style={{ minWidth: 230 }}><Icon name="srch" /><input id="aq" autoComplete="off" aria-label="Job number, customer name or mobile" placeholder="ALT-0002, name or mobile" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <Pills label="Show" value={tab} options={TABS.map(([k, l]) => [k, k === 'late' && kpis.late ? `${l} (${kpis.late})` : l] as const)} onChange={setTab} />
        {ctx?.canManage && <button className="btn" onClick={() => setDlg({ t: 'tailors' })}>Tailors</button>}
        <button className="btn p" onClick={() => setDlg({ t: 'new' })}><Icon name="plus" />New alteration</button>
      </div>
      {node}
      <div className={tab === 'open' ? undefined : 'panel'}>
        {tab === 'open' && jobs ? (
          // the open jobs as a board: at the shop, with the tailor, ready for pickup
          <div className="kan">
            {([['received', 'At shop'], ['with_tailor', 'With tailor'], ['ready', 'Ready for pickup']] as const).map(([st, title]) => {
              const col = shown.filter((a) => a.status === st)
              return (
                <div className="kcol" key={st}>
                  <h3>{title}<span className="kn">{col.length}</span></h3>
                  {col.length ? col.map((a, i) => {
                    const due = a.status === 'ready' && a.charge > 0 && !a.paid
                    return (
                      <div className="kc" key={a.id} style={{ '--i': i } as CSSProperties}>
                        <div className="row" style={{ alignItems: 'center', flexWrap: 'nowrap', gap: 12 }}>
                          <Thumb src={photoOf(a.item)} size={52} />
                          <div className="grow"><b className="kt">{a.item}</b><div className="sub">{a.no} · {a.customerName}</div></div>
                          {a.charge > 0 && <span className={`chip ${a.paid ? 'good' : 'acc'}`}>{formatRupees(a.charge)}{a.paid ? ' paid' : ''}</span>}
                        </div>
                        <div className="kw">{a.work.join(', ')}{a.notes ? <span className="sub"> · {a.notes}</span> : null}</div>
                        <div className="sub">{a.tailorName} · due {altDue(a.dueAt)}{a.late && <> <span className="chip bad">Late</span></>}</div>
                        <div className="row" style={{ marginTop: 12, alignItems: 'center' }}>
                          <button className="btn sm" onClick={() => setDlg({ t: 'tag', jobs: [a] })}>Tag</button>
                          {a.status === 'ready' && <button className="btn sm" onClick={() => setDlg({ t: 'wa', job: a })}>WhatsApp</button>}
                          <span className="grow" />
                          {ALT_NEXT[a.status] && (
                            <button className="btn p" disabled={due && !ctx?.canCollect} title={due && !ctx?.canCollect ? 'The cashier collects the charge' : undefined} onClick={() => void next(a)}>
                              {due ? 'Collect and hand over' : ALT_NEXT[a.status]} {a.status === 'ready' ? '✓' : '→'}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  }) : <div className="empty" style={{ padding: '18px 0' }}>Nothing here</div>}
                </div>
              )
            })}
          </div>
        ) : shown.length ? (
          <div className="tw"><table>
            <thead><tr><th>Job</th><th>Customer</th><th>Item and work</th><th>Tailor</th><th>Ready by</th><th>Status</th><th /></tr></thead>
            <tbody>{shown.map((a) => {
              const st = ALT_STATUS[a.status]
              const due = a.status === 'ready' && a.charge > 0 && !a.paid
              return (
                <tr key={a.id}>
                  <td><b className="mono">{a.no}</b><div className="sub mono">{a.billNo ?? 'No bill'}</div></td>
                  <td>{a.customerName}<div className="sub mono">{a.customerMobile}</div></td>
                  <td>{a.item}<div className="sub">{a.work.join(', ')}{a.notes ? ' · ' + a.notes : ''}</div>
                    {a.charge > 0 && <div className="sub">{formatRupees(a.charge)} {a.paid ? 'paid' : 'to collect'}</div>}</td>
                  <td>{a.tailorName}</td>
                  <td>{altDue(a.dueAt)}{a.late && <div><span className="chip bad">Late</span></div>}</td>
                  <td><span className={`chip ${st.tone}`}>{st.label}</span></td>
                  <td><div className="row">
                    {ALT_NEXT[a.status] && (
                      <button className="btn sm p" disabled={due && !ctx?.canCollect} title={due && !ctx?.canCollect ? 'The cashier collects the charge' : undefined} onClick={() => void next(a)}>
                        {due ? 'Collect and hand over' : ALT_NEXT[a.status]}
                      </button>
                    )}
                    <button className="btn sm" onClick={() => setDlg({ t: 'tag', jobs: [a] })}>Tag</button>
                    {a.status === 'ready' && <button className="btn sm" onClick={() => setDlg({ t: 'wa', job: a })}>WhatsApp</button>}
                  </div></td>
                </tr>
              )
            })}</tbody>
          </table></div>
        ) : <div className="empty">{jobs ? 'No jobs here.' : 'Loading…'}</div>}
      </div>

      {dlg?.t === 'new' && ctx && <NewAlteration ctx={ctx} onClose={() => setDlg(null)} onSaved={(j) => { setDlg({ t: 'tag', jobs: [j] }); void load(); void loadCtx() }} />}
      {dlg?.t === 'tag' && ctx && <TagModal jobs={dlg.jobs} ctx={ctx} onClose={() => setDlg(null)} />}
      {dlg?.t === 'wa' && ctx && <WaModal job={dlg.job} ctx={ctx} onClose={() => setDlg(null)} />}
      {dlg?.t === 'pay' && (
        <PayModal job={dlg.job} onClose={() => setDlg(null)}
          onDone={(job, bill, bctx) => { setDlg(bill && bctx ? { t: 'receipt', bill, ctx: bctx } : null); void load(); announce(); setMsg({ ok: true, text: `${job.no} paid and handed over.` }) }}
          onNoDay={() => setDlg(null)} />
      )}
      {dlg?.t === 'receipt' && <ReceiptModal bill={dlg.bill} ctx={dlg.ctx} onNew={() => setDlg(null)} />}
      {dlg?.t === 'tailors' && ctx && <TailorsModal ctx={ctx} onClose={() => setDlg(null)} onChanged={() => void loadCtx()} />}

    </>
  )
}

/* ---------- dialogs ---------- */

function WaModal({ job, ctx, onClose }: { job: AltJobDto; ctx: AltContext; onClose: () => void }) {
  const text = readyMessage(job, ctx.shop)
  return (
    <Modal title="Tell the customer it is ready" onClose={onClose}>
      <p style={{ margin: 0 }}>{job.no} is ready. This opens WhatsApp on the PC with the message ready; staff press Send.</p>
      <div className="receipt">{text}</div>
      <div className="mfoot">
        <a className="btn p" href={`https://wa.me/91${job.customerMobile}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </Modal>
  )
}

function PayModal({ job, onClose, onDone, onNoDay: _onNoDay }: {
  job: AltJobDto; onClose: () => void; onNoDay: () => void
  onDone: (job: AltJobDto, bill: BillDto | null, ctx: BillingContext | null) => void
}) {
  const [mode, setMode] = useState<PayMode>('cash')
  const [day, setDay] = useState<'checking' | 'open' | 'closed'>('checking')
  const { run, node } = useMsg()
  useEffect(() => { void window.api.billing.context().then((c) => setDay(c.session ? 'open' : 'closed'), () => setDay('open')) }, [])
  async function save() {
    const r = await run(() => window.api.alterations.deliver({ id: job.id, payMode: mode }))
    if (!r) return
    const bill = r.billId ? await window.api.billing.bill(r.billId).catch(() => null) : null
    const bctx = await window.api.billing.context().catch(() => null)
    onDone(r.job, bill, bctx)
  }
  if (day === 'closed') return <OpeningModal onStarted={() => setDay('open')} />

  return (
    <Modal title="Collect alteration charge" onClose={onClose}>
      {node}
      <p style={{ margin: 0 }}>{job.no} · {job.item}</p>
      <div className="tot"><span className="g">To collect</span><span className="g">{formatRupees(job.charge)}</span></div>
      <div className="f"><label htmlFor="ap-m">Paid by</label>
        <select id="ap-m" value={mode} onChange={(e) => setMode(e.target.value as PayMode)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select></div>
      <div className="hint">The charge includes {job.gstRate}% GST. A bill is made for it.</div>
      <div className="mfoot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn p" disabled={day !== 'open'} onClick={() => void save()}>Save and hand over</button></div>
    </Modal>
  )
}

/**
 * "Work needed" as typed ("Length shorten 1") into the tailor's work type and instruction: a first word that is one of the
 * types (Length, Waist, Sleeves, Fitting, Hem, Buttons) becomes the type, anything else is "Other".
 */
function workFromText(text: string): Pick<AltForm, 'work' | 'measures'> {
  const t = text.trim()
  const first = (t.split(/\s+/)[0] ?? '').toLowerCase().replace(/s$/, '')
  const type = ALT_WORKS.find((w) => w !== 'Other' && w.toLowerCase().replace(/s$/, '') === first) ?? 'Other'
  const rest = type === 'Other' ? t : t.slice(t.split(/\s+/)[0]!.length).trim()
  return { work: t ? [type] : [], measures: t ? { [type]: rest || t } : {} }
}

const OTHER = '__other'
const NEW = '__new'

function NewAlteration({ ctx, onClose, onSaved }: { ctx: AltContext; onClose: () => void; onSaved: (j: AltJobDto) => void }) {
  const [people, setPeople] = useState<{ id: string; name: string; mobile: string }[] | null>(null)
  const [pick, setPick] = useState('') // customer id, OTHER (type a mobile) or NEW
  const [mobile, setMobile] = useState('')
  const [cust, setCust] = useState<{ id: string; name: string; mobile: string } | null>(null)
  const [miss, setMiss] = useState(false)
  const [garments, setGarments] = useState<GarmentChoice[]>([])
  const [garment, setGarment] = useState('own')
  const [own, setOwn] = useState('')
  const [work, setWork] = useState('')
  const [form, setForm] = useState<AltForm>(() => emptyAltForm(ctx))
  const [adding, setAdding] = useState(false)
  const { run, setMsg, node } = useMsg()

  useEffect(() => { void window.api.alterations.customerSearch('').then(setPeople, () => setPeople([])) }, [])

  async function choose(c: { id: string; name: string; mobile: string } | null) {
    setCust(c)
    if (c) { const g = await window.api.alterations.garments(c.id).catch(() => []); setGarments(g); setGarment(g[0]?.key ?? 'own') }
    else { setGarments([]); setGarment('own') }
  }
  async function find(m = mobile) {
    const c = await run(() => window.api.alterations.customer(m))
    if (c === undefined) return
    setMiss(!c)
    await choose(c)
  }
  function pickCustomer(v: string) {
    setPick(v); setMiss(false)
    if (v === NEW) { setAdding(true); return }
    if (v === OTHER || !v) { void choose(null); return }
    void choose(people?.find((p) => p.id === v) ?? null)
  }
  async function save() {
    if (!cust) return setMsg({ ok: false, text: 'Choose the customer.' })
    if (garment === 'own' && !own.trim()) return setMsg({ ok: false, text: 'Type what the garment is.' })
    const f = { ...form, ...workFromText(work) }
    const err = altFormError(f)
    if (err) return setMsg({ ok: false, text: f.work.length ? err : 'Type the work needed, e.g. "Length shorten 1 inch".' })
    const g = garments.find((x) => x.key === garment)
    const j = await run(() => window.api.alterations.create({
      customerId: cust.id, billId: g?.billId ?? null, variantId: g?.variantId ?? null, ownItem: own, ...altFormCommon(f)
    }))
    if (j) onSaved(j)
  }

  return (
    <Modal title="New alteration" onClose={onClose}>
      {node}
      <div className="f"><label htmlFor="an-c">Customer</label>
        <select id="an-c" autoFocus value={pick} onChange={(e) => pickCustomer(e.target.value)}>
          <option value="" disabled>{people ? 'Choose the customer' : 'Loading…'}</option>
          {people?.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.mobile}</option>)}
          <option value={OTHER}>Another customer (type the mobile)…</option>
          {ctx.canCollect && <option value={NEW}>+ New customer…</option>}
        </select></div>
      {pick === OTHER && (
        <>
          <CustomerBox label="Mobile or name" search={(q) => window.api.alterations.customerSearch(q)} value={mobile}
            onChange={(t) => { setMobile(t); setMiss(false); void choose(null) }} onFind={(n) => void find(n)}
            onPick={(c) => { setMobile(c.mobile); setMiss(false); void find(c.mobile) }} />
          {cust && <div className="sub">Customer: <b>{cust.name}</b> · {cust.mobile}</div>}
          {miss && <div className="sub">No customer with this number.{ctx.canCollect ? ' Choose "+ New customer…" above.' : ' Ask the counter to add the customer first.'}</div>}
        </>
      )}
      <div className="f"><label htmlFor="an-i">Garment</label>
        <select id="an-i" value={garment} disabled={!cust} onChange={(e) => setGarment(e.target.value)}>
          {garments.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
          <option value="own">Customer's own garment</option>
        </select></div>
      {garment === 'own' && cust && <div className="f"><label htmlFor="an-o">What is the garment?</label><input id="an-o" value={own} placeholder="e.g. Grey formal trouser" onChange={(e) => setOwn(e.target.value)} /></div>}
      <div className="f"><label htmlFor="an-w">Work needed</label>
        <input id="an-w" value={work} placeholder="e.g. Length shorten 1 inch" onChange={(e) => setWork(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} /></div>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <div className="f grow"><label htmlFor="an-t">Tailor</label>
          <select id="an-t" value={form.tailorId} onChange={(e) => setForm({ ...form, tailorId: e.target.value })}>
            {!ctx.tailors.some((t) => t.active) && <option value="">No tailor yet (add one under Tailors)</option>}
            {ctx.tailors.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></div>
        <div className="f" style={{ width: 150 }}><label htmlFor="an-ch">Charge ₹</label>
          <input id="an-ch" type="number" min="0" placeholder="0" value={form.charge} onChange={(e) => setForm({ ...form, charge: e.target.value })} /></div>
      </div>
      <button className="btn p lg block" disabled={!cust} onClick={() => void save()}>Create & print tag</button>
      {adding && (
        <CustomerModal mobile={isIndianMobile(mobile) ? mobile : ''} onClose={() => { setAdding(false); setPick('') }}
          onSaved={(c: CustomerDto) => {
            setAdding(false)
            const row = { id: c.id, name: c.name, mobile: c.mobile }
            setPeople((p) => [...(p ?? []), row].sort((a, b) => a.name.localeCompare(b.name)))
            setPick(c.id); void choose(row)
          }} />
      )}
    </Modal>
  )
}

function TailorsModal({ ctx, onClose, onChanged }: { ctx: AltContext; onClose: () => void; onChanged: () => void }) {
  const [tailors, setTailors] = useState<TailorDto[]>(ctx.tailors)
  const [f, setF] = useState({ name: '', mobile: '', kind: 'In-house' as 'In-house' | 'Outside', rate: '60' })
  const { run, node } = useMsg()

  async function add() {
    const t = await run(() => window.api.alterations.saveTailor({ name: f.name, mobile: f.mobile, kind: f.kind, ratePerJob: toPaise(f.rate), active: true }), 'Tailor added.')
    if (t) { setTailors(t); setF({ ...f, name: '', mobile: '' }); onChanged() }
  }
  async function toggle(t: TailorDto) {
    const r = await run(() => window.api.alterations.saveTailor({ id: t.id, name: t.name, mobile: t.mobile, kind: t.kind, ratePerJob: t.ratePerJob, active: !t.active }))
    if (r) { setTailors(r); onChanged() }
  }
  return (
    <Modal title="Tailors" wide onClose={onClose}>
      {node}
      <div className="tw"><table>
        <thead><tr><th>Name</th><th>Mobile</th><th>Type</th><th className="r">Rate per job</th><th className="r">Open jobs</th><th /></tr></thead>
        <tbody>{tailors.map((t) => (
          <tr key={t.id}><td>{t.name}{!t.active && <> <span className="chip muted">Inactive</span></>}</td><td className="mono">{t.mobile}</td><td>{t.kind}</td>
            <td className="r num">{formatRupees(t.ratePerJob)}</td><td className="r num">{t.openJobs}</td>
            <td><button className="btn sm" onClick={() => void toggle(t)}>{t.active ? 'Make inactive' : 'Make active'}</button></td></tr>
        ))}</tbody>
      </table></div>
      <div className="row">
        <div className="f"><label htmlFor="tl-n">New tailor name</label><input id="tl-n" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div className="f"><label htmlFor="tl-m">Mobile</label><input id="tl-m" inputMode="numeric" maxLength={10} value={f.mobile} onChange={(e) => setF({ ...f, mobile: cleanMobile(e.target.value) })} /><MobileHint value={f.mobile} /></div>
        <div className="f"><label htmlFor="tl-k">Type</label><select id="tl-k" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'In-house' | 'Outside' })}><option>In-house</option><option>Outside</option></select></div>
        <div className="f"><label htmlFor="tl-c">Rate per job ₹</label><input id="tl-c" type="number" min="0" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></div>
        <button className="btn" onClick={() => void add()}>Add tailor</button>
      </div>
      <div className="mfoot"><button className="btn" onClick={onClose}>Close</button></div>
    </Modal>
  )
}
