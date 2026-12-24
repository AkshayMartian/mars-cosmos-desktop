import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { formatRupees, toPaise } from '@shared/money'
import { ALT_BOARD,
  ALT_NEXT, altDue, /* WHATSAPP-FUTURE: readyMessage, */ type AltContext, type AltJobDto, type GarmentChoice, type TailorDto
} from '@shared/alterations'
import type { PayMode } from '@shared/billing'
import type { StaffPublic } from '@shared/types'
import { cleanMobile } from '@shared/mobile'
import { MobileHint, Modal, useMsg } from '../ui'
import { altFormCommon, altFormError, emptyAltForm, TagModal, type AltForm } from './AlterationForm'
import { OpeningModal, ReceiptModal } from './Billing'
import type { BillDto, BillingContext } from '@shared/billing'

type Tab = (typeof ALT_BOARD)[number][0]

type Dlg =
  | { t: 'new' }
  | { t: 'tag'; jobs: AltJobDto[] }
  // WHATSAPP-FUTURE: | { t: 'wa'; job: AltJobDto }
  | { t: 'pay'; job: AltJobDto }
  | { t: 'tailors' }
  | { t: 'receipt'; bill: BillDto; ctx: BillingContext }
  | null

const announce = () => window.dispatchEvent(new Event('mars:sale-saved'))

export function Alterations(_props: { user: StaffPublic }) {
  const [ctx, setCtx] = useState<AltContext | null>(null)
  const [jobs, setJobs] = useState<AltJobDto[] | null>(null)
  const [tab, setTab] = useState<Tab>('received')
  const [dlg, setDlg] = useState<Dlg>(null)
  const { run, setMsg, node } = useMsg()

  const loadSeq = useRef(0)
  const load = useCallback(async () => {
    const mine = ++loadSeq.current // an older, slower search must not replace a newer one
    const r = await run(() => window.api.alterations.list(''))
    if (r && mine === loadSeq.current) setJobs(r.jobs)
  }, [run])
  const loadCtx = useCallback(() => run(() => window.api.alterations.context()).then((c) => c && setCtx(c)), [run])
  useEffect(() => { void load() }, [load])
  useEffect(() => { void loadCtx() }, [loadCtx])

  const count = (s: Tab) => (jobs ?? []).filter((j) => j.status === s).length
  const shown = (jobs ?? []).filter((j) => j.status === tab)

  async function next(j: AltJobDto) {
    if (j.status === 'ready' && j.charge > 0 && !j.paid) return setDlg({ t: 'pay', job: j })
    const r = await run(() => window.api.alterations.advance(j.id))
    if (!r) return
    void load()
    if (r.status === 'with_tailor') setMsg({ ok: true, text: `${r.no} sent to ${r.tailorName}.` })
    // WHATSAPP-FUTURE: was setDlg({ t: 'wa', job: r }), the "tell the customer it is ready" WhatsApp dialog
    else if (r.status === 'ready') setMsg({ ok: true, text: `${r.no} is ready for pickup.` })
    else setMsg({ ok: true, text: `${r.no} handed over.` })
  }

  return (
    <div className="rpage">
      <div className="row rbar">
        <div className="rseg" role="tablist" aria-label="Show">
          {ALT_BOARD.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l} ({count(k)})</button>)}
        </div>
        <span className="grow" />
        {ctx?.canManage && <button className="btn" onClick={() => setDlg({ t: 'tailors' })}>Tailors</button>}
        <button className="btn p" onClick={() => setDlg({ t: 'new' })}><Icon name="plus" />New alteration</button>
      </div>
      {node}
      <div className="card rtable">
        <table>
          <thead><tr><th>Tag</th><th>Customer</th><th>Garment</th><th>Work needed</th><th>Tailor</th><th>Due</th><th>Charge</th><th /></tr></thead>
          <tbody>
            {shown.length ? shown.map((a) => {
              const due = a.status === 'ready' && a.charge > 0 && !a.paid
              return (
                <tr key={a.id} className="hv">
                  <td><b>{a.no}</b></td>
                  <td>{a.customerName}</td>
                  <td>{a.item}</td>
                  <td>{a.work.join(', ')}{a.notes ? <span className="muted"> · {a.notes}</span> : null}</td>
                  <td>{a.tailorName}</td>
                  <td>{altDue(a.dueAt)}{a.late && <> <span className="chip bad">Late</span></>}</td>
                  <td>{a.charge > 0 ? formatRupees(a.charge) : '—'}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {ALT_NEXT[a.status] && (
                      <button className={a.status === 'ready' ? 'btn sm g' : 'btn sm p'} disabled={due && !ctx?.canCollect} title={due && !ctx?.canCollect ? 'The cashier collects the charge' : undefined} onClick={() => void next(a)}>
                        {due ? 'Collect and hand over' : a.status === 'ready' ? 'Handed over' : ALT_NEXT[a.status]}
                      </button>
                    )}
                  </td>
                </tr>
              )
            }) : <tr><td colSpan={8} className="empty">{jobs ? 'Nothing here' : 'Loading…'}</td></tr>}
          </tbody>
        </table>
      </div>

      {dlg?.t === 'new' && ctx && <NewAlteration ctx={ctx} onClose={() => setDlg(null)} onSaved={(j) => { setDlg({ t: 'tag', jobs: [j] }); void load(); void loadCtx() }} />}
      {dlg?.t === 'tag' && ctx && <TagModal jobs={dlg.jobs} ctx={ctx} onClose={() => setDlg(null)} />}
      {/* WHATSAPP-FUTURE: {dlg?.t === 'wa' && ctx && <WaModal job={dlg.job} ctx={ctx} onClose={() => setDlg(null)} />} */}
      {dlg?.t === 'pay' && (
        <PayModal job={dlg.job} onClose={() => setDlg(null)}
          onDone={(job, bill, bctx) => { setDlg(bill && bctx ? { t: 'receipt', bill, ctx: bctx } : null); void load(); announce(); setMsg({ ok: true, text: `${job.no} paid and handed over.` }) }}
          onNoDay={() => setDlg(null)} />
      )}
      {dlg?.t === 'receipt' && <ReceiptModal bill={dlg.bill} ctx={dlg.ctx} onNew={() => setDlg(null)} />}
      {dlg?.t === 'tailors' && ctx && <TailorsModal ctx={ctx} onClose={() => setDlg(null)} onChanged={() => void loadCtx()} />}
    </div>
  )
}

/* ---------- dialogs ---------- */

/* WHATSAPP-FUTURE: the "Tell the customer it is ready" dialog (opens WhatsApp with the message ready; staff press Send)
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
*/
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

function NewAlteration({ ctx, onClose, onSaved }: { ctx: AltContext; onClose: () => void; onSaved: (j: AltJobDto) => void }) {
  const [people, setPeople] = useState<{ id: string; name: string; mobile: string }[] | null>(null)
  const [pick, setPick] = useState('') // customer id
  const [cust, setCust] = useState<{ id: string; name: string; mobile: string } | null>(null)
  const [garments, setGarments] = useState<GarmentChoice[]>([])
  const [garment, setGarment] = useState('own')
  const [own, setOwn] = useState('')
  const [form, setForm] = useState<AltForm>(() => ({ ...emptyAltForm(ctx), work: ['Other'] }))
  const [needed, setNeeded] = useState('')
  const { run, setMsg, node } = useMsg()

  useEffect(() => { void window.api.alterations.customerSearch('').then(setPeople, () => setPeople([])) }, [])

  async function choose(c: { id: string; name: string; mobile: string } | null) {
    setCust(c)
    if (c) { const g = await window.api.alterations.garments(c.id).catch(() => []); setGarments(g); setGarment(g[0]?.key ?? 'own') }
    else { setGarments([]); setGarment('own') }
  }
  function pickCustomer(v: string) {
    setPick(v)
    void choose(people?.find((p) => p.id === v) ?? null)
  }
  async function save() {
    if (!cust) return setMsg({ ok: false, text: 'Choose the customer.' })
    if (garment === 'own' && !own.trim()) return setMsg({ ok: false, text: 'Type what the garment is.' })
    if (!needed.trim()) return setMsg({ ok: false, text: 'Type the work needed.' })
    const f: AltForm = { ...form, work: ['Other'], measures: { Other: needed.trim() } }
    const err = altFormError(f)
    if (err) return setMsg({ ok: false, text: err })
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
        </select></div>
      <div className="f"><label htmlFor="an-i">Garment</label>
        <select id="an-i" value={garment} disabled={!cust} onChange={(e) => setGarment(e.target.value)}>
          {garments.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
          <option value="own">Customer's own garment</option>
        </select></div>
      {garment === 'own' && cust && <div className="f"><label htmlFor="an-o">What is the garment?</label><input id="an-o" value={own} placeholder="e.g. Grey formal trouser" onChange={(e) => setOwn(e.target.value)} /></div>}
      <div className="f"><label htmlFor="an-w">Work needed</label><input id="an-w" value={needed} placeholder="e.g. Length shorten 1 inch" onChange={(e) => setNeeded(e.target.value)} /></div>
      <div className="row an-row">
        <div className="f"><label htmlFor="an-t">Tailor</label>
          <select id="an-t" value={form.tailorId} onChange={(e) => setForm({ ...form, tailorId: e.target.value })}>
            {!ctx.tailors.some((t) => t.active) && <option value="">No tailor yet</option>}
            {ctx.tailors.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></div>
        <div className="f an-charge"><label htmlFor="an-c2">Charge ₹</label><input id="an-c2" type="number" min="0" value={form.charge} onChange={(e) => setForm({ ...form, charge: e.target.value })} /></div>
      </div>
      <div className="an-foot"><button className="btn p" disabled={!cust} onClick={() => void save()}>Save & print tag</button></div>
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
