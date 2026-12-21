import { useCallback, useEffect, useRef, useState } from 'react'
import { formatRupees, mrpOffer, offerText, toPaise } from '@shared/money'
import { discountParts, gstRows, receiptText /* WHATSAPP-FUTURE: , whatsappText */ } from '@shared/receipt'
import type { BillDetail, BillListRow, BillPeriod, BillStatusFilter } from '@shared/bills'
import type { BillDto, BillingContext } from '@shared/billing'
import type { StaffPublic } from '@shared/types'
import { fmtDate, Modal, useMsg } from '../ui'
import { ApprovalModal } from './Billing'
import { Icon } from '../components/Icon'

const modeName = (m: string): string => m.replace('_', ' ').toUpperCase()

/** Tell the top bar ("My sales today") that a bill changed. */
const announce = () => window.dispatchEvent(new Event('mars:sale-saved'))

type Dlg = { t: 'collect'; error?: string } | { t: 'receipt' } | { t: 'cancel'; error?: string } | { t: 'approval'; reason: string; error?: string } | null

const Row = ({ label, value }: { label: string; value: string }) => <><span>{label}</span><span className="num">{value}</span></>

/** How the total was reached, in the order the receipt prints it. */
function BillTotals({ b }: { b: BillDto }) {
  const parts = discountParts(b)
  const less = (p: number) => formatRupees(-p)
  const gst = gstRows(b)
  const pieces = b.lines.reduce((n, l) => n + (l.service ? 0 : l.qty), 0)
  return (
    <div className="tot" aria-label="Bill totals">
      {pieces > 0 && <Row label="Items" value={String(pieces)} />}
      {b.type === 'sale' && <Row label="Subtotal" value={formatRupees(b.subtotal)} />}
      {parts ? (
        <>
          {parts.item > 0 && <Row label="Item discounts" value={less(parts.item)} />}
          {parts.bill > 0 && <Row label="Bill discount" value={less(parts.bill)} />}
        </>
      ) : b.discount > 0 && <Row label="Discount" value={less(b.discount)} />}
      {!!b.coinsUsed && !!b.coinValue && <Row label={`Coins used (${b.coinsUsed})`} value={less(b.coinValue)} />}
      {gst.added.map(([label, amount]) => amount !== 0 && <Row key={label} label={label} value={formatRupees(amount)} />)}
      {b.roundOff !== 0 && <Row label="Round off" value={formatRupees(b.roundOff)} />}
      <span className="g">Total</span><span className="g">{formatRupees(b.grand)}</span>
      {gst.included.map(([label, amount]) => amount !== 0 && <Row key={label} label={`${label} (included)`} value={formatRupees(amount)} />)}
    </div>
  )
}

/** intent 'bill:<id>' (from Return / exchange): open that bill straight away, with the list on All. */
export function Bills({ intent, onReturns }: { user: StaffPublic; intent?: string; onReturns?: () => void }) {
  const openId = intent?.startsWith('bill:') ? intent.slice(5) : null
  const [period, setPeriod] = useState<BillPeriod>(openId ? 'all' : 'today')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<BillStatusFilter>('all')
  const [rows, setRows] = useState<BillListRow[] | null>(null)
  const [selId, setSelId] = useState<string | null>(null)
  const [detail, setDetail] = useState<BillDetail | null>(null)
  const [ctx, setCtx] = useState<BillingContext | null>(null)
  const [dlg, setDlg] = useState<Dlg>(null)
  const [reason, setReason] = useState('')
  const [got, setGot] = useState<{ amount: string; mode: 'cash' | 'upi' | 'card' }>({ amount: '', mode: 'cash' })
  const approval = useRef<{ staffId: string; pin: string } | undefined>(undefined)
  const { run, setMsg, node } = useMsg()
  const { run: runP, node: printMsg } = useMsg()

  const loadSeq = useRef(0)
  const load = useCallback(() => {
    const mine = ++loadSeq.current // an older, slower search must not replace a newer one
    void run(() => window.api.bills.list(period, q, status)).then((r) => { if (r && mine === loadSeq.current) setRows(r) })
  }, [run, period, q, status])
  useEffect(() => { load() }, [load])
  useEffect(() => { void window.api.billing.context().then(setCtx, () => undefined) }, [])
  useEffect(() => { if (openId) void open(openId) }, [openId]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = useCallback(async (id: string) => {
    setSelId(id)
    const d = await run(() => window.api.bills.detail(id))
    if (d) setDetail(d)
  }, [run])

  async function collect() {
    if (!detail) return
    try {
      const d = await window.api.bills.collect({ billId: detail.bill.id, mode: got.mode, amount: toPaise(got.amount) })
      setDetail(d); setDlg(null)
      setMsg({ ok: true, text: d.bill.due > 0 ? `Payment saved. ${formatRupees(d.bill.due)} is still unpaid.` : `Bill ${d.bill.no} is fully paid.` })
      announce(); load()
    } catch (e) { setDlg({ t: 'collect', error: e instanceof Error ? e.message : 'Something went wrong.' }) }
  }

  async function cancel() {
    if (!detail) return
    const text = reason.trim()
    if (!text) return setDlg({ t: 'cancel', error: 'Type a reason.' })
    if (detail.needsApproval && !approval.current) return setDlg({ t: 'approval', reason: 'Cancelling a bill needs a manager or owner.' })
    try {
      const d = await window.api.bills.cancel({ billId: detail.bill.id, reason: text, approval: approval.current })
      setDetail(d); setDlg(null); setReason(''); approval.current = undefined
      setMsg({ ok: true, text: `Bill ${d.bill.no} cancelled. Stock is back.` })
      announce(); load()
    } catch (e) {
      const m = e instanceof Error ? e.message : 'Something went wrong.'
      if (approval.current && /approv|PIN/i.test(m)) { approval.current = undefined; setDlg({ t: 'approval', reason: 'Cancelling a bill needs a manager or owner.', error: m }) }
      else setDlg({ t: 'cancel', error: m })
    }
  }

  const b = detail?.bill
/* WHATSAPP-FUTURE: send the bill on WhatsApp
  const mobile = b?.customer?.mobile
  const noConsent = !!b?.customer && b.customer.waConsent === false // they have not agreed to WhatsApp bills
  const wa = b && ctx && mobile && !noConsent && b.type === 'sale' ? `https://wa.me/91${mobile}?text=${encodeURIComponent(whatsappText(b, ctx.shop))}` : null
*/

  return (
    <>
      <div className="head">
        <h1>Bills</h1>
        {onReturns && <button className="btn p" onClick={onReturns}><Icon name="swap" />Return / exchange</button>}
      </div>
      {node}
      <div className="cols">
        <div className="panel">
          <div className="row">
            <div className="f"><label htmlFor="bq">Bill number, mobile or name</label>
              <input id="bq" autoFocus autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            <div className="f" style={{ maxWidth: 170 }}><label htmlFor="bp">Period</label>
              <select id="bp" value={period} onChange={(e) => setPeriod(e.target.value as BillPeriod)}>
                <option value="today">Today</option><option value="7">Last 7 days</option><option value="all">All</option>
              </select></div>
            <div className="f" style={{ maxWidth: 170 }}><label htmlFor="bs">Status</label>
              <select id="bs" value={status} onChange={(e) => { const v = e.target.value as BillStatusFilter; setStatus(v); if (v === 'unpaid') setPeriod('all') }}>
                <option value="all">All</option><option value="paid">Paid</option><option value="unpaid">Unpaid</option><option value="cancelled">Cancelled</option><option value="return">Return</option>
              </select></div>
          </div>
          {rows?.length ? (
            <div className="tw"><table>
              <thead><tr><th>Bill no</th><th>Time</th><th>Customer</th><th className="r">Total</th><th>Paid by</th><th>Status</th></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.id} className={`click${selId === r.id ? ' sel' : ''}`} onClick={() => void open(r.id)}>
                  <td className="mono">{r.no}</td><td>{fmtDate(r.at)}</td><td>{r.customerName ?? 'Walk-in'}</td>
                  <td className="r num">{formatRupees(r.grand)}</td><td>{r.modes.map(modeName).join(' + ')}</td>
                  <td>{r.type === 'return' ? <span className="chip warn">Return</span> : r.status === 'cancelled' ? <span className="chip bad">Cancelled</span> : r.due > 0 ? <span className="chip bad">Unpaid {formatRupees(r.due)}</span> : <span className="chip good">Paid</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <div className="empty">{rows ? 'No bills for this filter. Make a bill on Billing, or choose "All" in Period and Status.' : 'Loading…'}</div>}
        </div>

        <div className="panel">
          {b && detail ? (
            <>
              <h2 className="mono">{b.no}</h2>
              <div className="sub">{fmtDate(b.at)} · {b.staffName}{b.staffPhone ? ` ${b.staffPhone}` : ''} · {b.customer?.name ?? 'Walk-in'}{b.customer?.mobile ? ` ${b.customer.mobile}` : ''}</div>
              {b.customer?.gstin && <div className="sub">Buyer GSTIN {b.customer.gstin}</div>}
              <div className="tw"><table><tbody>
                {b.lines.map((l, i) => {
                  const offer = b.type === 'sale' && l.mrp ? mrpOffer(l.mrp, l.price, 'percent', l.offerPercent ?? 0) : null
                  return (
                    <tr key={i}><td>{l.name}{!l.service && <div className="sub">{l.colour} · {l.size}</div>}
                      {detail.lineSerials?.[i]?.length ? (
                        <div className="sub" aria-label="Serial numbers">Serial {detail.lineSerials[i]!.map((x, k) => <span key={x.serial}>{k > 0 && ', '}<b className="mono">{x.serial}</b>{x.back && b.status === 'completed' ? ' (returned)' : ''}</span>)}</div>
                      ) : null}
                      {offer && <div className="coffer">MRP <s>{formatRupees(l.mrp!)}</s> · {offerText(offer)}</div>}
                      <div className="sub num">{[b.type === 'sale' ? `Price ${formatRupees(l.price)}` : '', l.itemDisc ? `Item discount −${formatRupees(l.itemDisc)}` : '', l.rate ? `GST ${l.rate}%` : ''].filter(Boolean).join(' · ')}</div>
                    </td><td className="num">× {l.qty}</td><td className="r num">{formatRupees(l.total)}</td></tr>
                  )
                })}
              </tbody></table></div>
              <BillTotals b={b} />
              <div className="tot">
                {b.payments.length ? b.payments.map((p, i) => <Row key={i} label={`Paid by ${modeName(p.mode)}`} value={formatRupees(p.amount)} />) : <Row label="Paid" value="—" />}
                {b.due > 0 && <><span className="g">Unpaid</span><span className="g" style={{ color: 'var(--bad-ink)' }}>{formatRupees(b.due)}</span></>}
                {!!b.coinsEarned && <Row label="Coins earned" value={String(b.coinsEarned)} />}
                {b.alterations?.map((a) => <Row key={a.id} label={`Alteration ${a.no}`} value={`${a.work.join(', ')} · ready ${fmtDate(a.dueAt)}`} />)}
                {detail.cancelReason && <Row label="Cancelled" value={`${detail.cancelReason}${detail.cancelledBy ? ` (by ${detail.cancelledBy})` : ''}`} />}
              </div>
              <div className="row">
                {b.due > 0 && <button className="btn p" onClick={() => { setGot({ amount: String(b.due / 100), mode: 'cash' }); setDlg({ t: 'collect' }) }}>Receive payment</button>}
                <button className="btn" onClick={() => setDlg({ t: 'receipt' })}>Reprint</button>
                {/* WHATSAPP-FUTURE: {wa ? <a className="btn" href={wa} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a> : <button className="btn" disabled title={b.type === 'return' ? 'Not for return bills' : noConsent ? 'This customer has not agreed to WhatsApp bills. Edit the customer to record their consent.' : 'This bill has no customer mobile'}>Send on WhatsApp</button>} */}
                {detail.cancellable && <button className="btn danger" onClick={() => { setReason(''); setDlg({ t: 'cancel' }) }}>Cancel bill</button>}
              </div>
              {detail.cancelHint && b.status === 'completed' && b.type === 'sale' && <div className="hint">{detail.cancelHint}</div>}
            </>
          ) : <div className="empty">Click a bill to see it.</div>}
        </div>
      </div>

      {dlg?.t === 'receipt' && b && ctx && (
        <Modal title={`${b.type === 'return' ? 'Return receipt' : 'Receipt'} (duplicate)`} wide onClose={() => setDlg(null)}>
          <div className="receipt" aria-label="Receipt">{receiptText(b, ctx.shop, ctx.gstScheme, true)}</div>
          {printMsg}
          <div className="mfoot"><button className="btn" onClick={() => void runP(() => window.api.print.receipt(b.id, true), 'Sent to the receipt printer.')}>Print</button><button className="btn p" autoFocus onClick={() => setDlg(null)}>Close</button></div>
        </Modal>
      )}
      {dlg?.t === 'collect' && b && (
        <Modal title="Receive payment" onClose={() => setDlg(null)}>
          <p style={{ margin: 0 }}>Bill {b.no}{b.customer ? ` · ${b.customer.name}` : ''}: <b>{formatRupees(b.due)}</b> is unpaid.</p>
          <div className="row">
            <div className="f"><label htmlFor="rc-a">Amount received ₹</label><input id="rc-a" type="number" min="0" autoFocus value={got.amount} onChange={(e) => setGot({ ...got, amount: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void collect()} /></div>
            <div className="f"><label htmlFor="rc-m">Paid by</label>
              <select id="rc-m" value={got.mode} onChange={(e) => setGot({ ...got, mode: e.target.value as 'cash' | 'upi' | 'card' })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select></div>
          </div>
          <div className="err" role="alert">{dlg.error ?? ''}</div>
          <div className="mfoot"><button className="btn" onClick={() => setDlg(null)}>Cancel</button><button className="btn p" onClick={() => void collect()}>Save payment</button></div>
        </Modal>
      )}
      {dlg?.t === 'cancel' && b && (
        <Modal title="Cancel this bill?" onClose={() => setDlg(null)}>
          <p style={{ margin: 0 }}>Stock goes back and the sale is removed from today's totals. The bill stays in the list as Cancelled.</p>
          <div className="f"><label htmlFor="cf-r">Reason</label>
            <input id="cf-r" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void cancel()} /></div>
          <div className="err" role="alert">{dlg.error ?? ''}</div>
          <div className="mfoot"><button className="btn" onClick={() => setDlg(null)}>Keep</button><button className="btn danger" onClick={() => void cancel()}>Cancel bill</button></div>
        </Modal>
      )}
      {dlg?.t === 'approval' && ctx && (
        <ApprovalModal reasons={[dlg.reason]} error={dlg.error} approvers={ctx.approvers} onCancel={() => setDlg(null)}
          onApprove={(a) => { approval.current = a; void cancel() }} />
      )}

    </>
  )
}
