import { Fragment, useEffect, useState, type CSSProperties } from 'react'
import type { SupplierBill, SupplierDto } from '@shared/catalogue'
import { formatRupees } from '@shared/money'
import { fmtDay, Modal, pickBillFile, useMsg } from '../ui'
import { Icon } from '../components/Icon'
import { Avatar } from '../components/Parts'
import { SupplierDetails } from '../components/SupplierDetails'
import { SupplierModal } from './SupplierModal'

/** The suppliers of the shop: their details, and every bill bought from them with its items and uploaded file. */
export function Suppliers({ onStockIn }: { onStockIn: () => void }) {
  const [list, setList] = useState<SupplierDto[] | null>(null)
  const [q, setQ] = useState('')
  const [selId, setSelId] = useState<string | null>(null)
  const [bills, setBills] = useState<SupplierBill[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [dlg, setDlg] = useState<{ editing?: SupplierDto } | null>(null)
  const [images, setImages] = useState<Record<string, string>>({})
  const [zoom, setZoom] = useState<{ bill: SupplierBill; src: string } | null>(null)
  const [billTick, setBillTick] = useState(0)
  const [tick, setTick] = useState(0)
  const { run, setMsg, node } = useMsg()

  useEffect(() => { void run(() => window.api.stock.suppliers()).then((r) => r && setList(r)) }, [tick, run])
  const needle = q.trim().toLowerCase()
  const shown = (list ?? []).filter((s) => !needle || [s.name, s.mobile, s.gstin, s.address].some((v) => v?.toLowerCase().includes(needle)))
  const sel = list?.find((s) => s.id === selId) ?? null
  // the first supplier opens by itself
  useEffect(() => { if (!selId && list?.[0]) setSelId(list[0].id) }, [list, selId])
  useEffect(() => { setBills(null); setOpen(null) }, [selId])
  useEffect(() => {
    let stale = false
    if (selId) void run(() => window.api.stock.supplierBills(selId)).then((r) => { if (r && !stale) setBills(r) })
    return () => { stale = true }
  }, [selId, billTick, run])
  // the uploaded bill photos, read one by one so a long list opens at once
  useEffect(() => {
    let stale = false
    void (async () => {
      for (const b of bills ?? []) {
        if (stale || b.file !== 'jpg') continue
        const src = await window.api.stock.billImage(b.purchaseId).catch(() => null)
        if (src && !stale) setImages((m) => ({ ...m, [b.purchaseId]: src }))
      }
    })()
    return () => { stale = true }
  }, [bills])

  const upload = (b: SupplierBill) => pickBillFile(
    async (picked) => {
      const ok = await run(async () => { await window.api.stock.addBillFile(b.purchaseId, picked.file); return true })
      if (ok) { setZoom(null); setBillTick((t) => t + 1); setMsg({ ok: true, text: 'Bill file saved.' }) }
    },
    (text) => setMsg({ ok: false, text })
  )
  const view = (b: SupplierBill) => void run(() => window.api.stock.openBill(b.purchaseId))

  const pieces = (bills ?? []).reduce((a, b) => a + b.qty, 0)
  // money is null for store staff: then no value column and no total
  const money = !!bills?.length && bills[0]!.total !== null
  const total = (bills ?? []).reduce((a, b) => a + (b.total ?? 0), 0)

  return (
    <>
      {node}
      <div className="cgrid">
        <div className="cside">
          <div className="row" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
            <label className="search grow"><Icon name="srch" /><input id="supq" aria-label="Search suppliers" placeholder="Name, mobile or GSTIN…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <button className="btn p" onClick={() => setDlg({})}><Icon name="plus" />Add</button>
          </div>
          {shown.length ? (
            <div className="clist">
              {shown.map((s, i) => (
                <button key={s.id} type="button" className="crow" aria-current={selId === s.id} style={{ '--i': Math.min(i, 12) } as CSSProperties} onClick={() => setSelId(s.id)}>
                  <Avatar name={s.name} size={40} />
                  <div className="grow"><b>{s.name}</b><div className="muted num" style={{ fontSize: 12 }}>{s.mobile ?? 'No mobile saved'}</div></div>
                </button>
              ))}
            </div>
          ) : list && <div className="empty">{needle ? 'No suppliers match.' : 'No suppliers yet. Click "Add", or add one in Stock in.'}</div>}
        </div>

        <div className="card cdet" key={sel?.id ?? 'none'}>
          {sel ? (
            <>
              <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <h3>Supplier details</h3>
                <div className="row">
                  <button className="btn" onClick={() => setDlg({ editing: sel })}>Edit</button>
                  <button className="btn p" onClick={onStockIn}>Stock in</button>
                </div>
              </div>
              <SupplierDetails s={sel} />
              {bills && (
                <>
                  <h3>Bills</h3>
                  {bills.length ? (
                    <>
                      <div className="sub">
                        {bills.length} bill{bills.length === 1 ? '' : 's'} · {pieces} pcs{money && <> · total {formatRupees(total)}</>}
                      </div>
                      <div className="tw">
                        <table className="supbills">
                          <thead><tr><th>Bill image</th><th>Bill no</th><th>Date</th><th className="num">Pieces</th>{money && <th className="num">Amount</th>}<th /></tr></thead>
                          <tbody>
                            {bills.map((b) => (
                              <Fragment key={b.purchaseId}>
                                <tr>
                                  <td>
                                    {b.file === null ? <button className="btn sm" onClick={() => upload(b)}>Upload bill</button>
                                      : b.file === 'pdf' ? <button className="billthumb pdf" title="Open the PDF" onClick={() => view(b)}>PDF</button>
                                        : images[b.purchaseId]
                                          ? <button className="billthumb" title="See the full bill" onClick={() => setZoom({ bill: b, src: images[b.purchaseId]! })}><img src={images[b.purchaseId]} alt={'Bill ' + (b.billNo ?? '')} /></button>
                                          : <button className="btn sm" onClick={() => view(b)}>View bill</button>}
                                  </td>
                                  <td><b>{b.billNo ?? '—'}</b></td>
                                  <td>{fmtDay(b.billDate || b.at)}</td>
                                  <td className="num">{b.qty}</td>
                                  {money && <td className="num">{formatRupees(b.total ?? 0)}</td>}
                                  <td>
                                    <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                                      <button className="btn sm" aria-expanded={open === b.purchaseId} onClick={() => setOpen(open === b.purchaseId ? null : b.purchaseId)}>{open === b.purchaseId ? 'Hide items' : 'Items'}</button>
                                      {b.file === 'pdf' && <button className="btn sm" onClick={() => upload(b)}>Replace</button>}
                                    </div>
                                  </td>
                                </tr>
                                {open === b.purchaseId && (
                                  <tr className="items">
                                    <td colSpan={money ? 6 : 5}>
                                      <table>
                                        <tbody>
                                          {b.lines.map((l, i) => (
                                            <tr key={i}><td>{l.label}</td><td className="num">{l.qty} pcs</td>{l.cost !== null && <td className="num">{formatRupees(l.cost)} each</td>}</tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  ) : <div className="empty">Nothing bought from this supplier yet. Their bills appear here after a Stock in.</div>}
                </>
              )}
            </>
          ) : <div className="empty">Click a supplier to see their details and bills.</div>}
        </div>
      </div>

      {zoom && (
        <Modal title={'Bill ' + (zoom.bill.billNo ?? fmtDay(zoom.bill.billDate || zoom.bill.at))} wide onClose={() => setZoom(null)}>
          <img className="zoomph" src={zoom.src} alt="Supplier bill" />
          <div className="mfoot">
            <button className="btn" onClick={() => upload(zoom.bill)}>Replace</button>
            <button className="btn p" onClick={() => view(zoom.bill)}>Open in photo viewer</button>
          </div>
        </Modal>
      )}
      {dlg && (
        <SupplierModal editing={dlg.editing} onClose={() => setDlg(null)}
          onSaved={(s) => { setDlg(null); setQ(''); setSelId(s.id); setTick((t) => t + 1); setMsg({ ok: true, text: 'Supplier saved.' }) }} />
      )}
    </>
  )
}
