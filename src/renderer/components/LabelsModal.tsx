import { useEffect, useState } from 'react'
import { LABEL_CSS, LABEL_SIZES, MAX_PER_ITEM, labelHtml, labelSize, type StickerContext, type StickerItem } from '@shared/stickers'
import { Modal, num, useMsg } from '../ui'

export type LabelSource = { variants: string[] } | { purchase: string }
const keyOf = (it: StickerItem): string => it.bunch?.code ?? it.variantId

/** Print Barcode Labels: one label per piece (items with serial numbers: one per piece, each with its own serial). */
export function LabelsModal({ source, onClose }: { source: LabelSource; onClose: () => void }) {
  const [ctx, setCtx] = useState<StickerContext | null>(null)
  const [items, setItems] = useState<StickerItem[] | null>(null)
  const [qty, setQty] = useState<Record<string, string>>({})
  const [sel, setSel] = useState(0)
  const [busy, setBusy] = useState(false)
  const [sizeId, setSizeId] = useState('') // '' = the size saved in Settings
  const { run, setMsg, node } = useMsg()

  useEffect(() => {
    void window.api.stickers.context().then(setCtx, () => undefined)
    const load = 'variants' in source ? window.api.stickers.stock(source.variants) : window.api.stickers.lastPurchase(source.purchase)
    void load.then((r) => {
      setItems(r)
      setQty(Object.fromEntries(r.map((i) => [keyOf(i), String(i.bunch ? 1 : i.qty)])))
    }, (e: unknown) => { setItems([]); setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load the items.' }) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const count = (i: StickerItem): number => Math.max(0, Math.floor(num(qty[keyOf(i)] ?? '0')))
  const maxOf = (i: StickerItem): number => (i.serials ? Math.min(i.serials.length, MAX_PER_ITEM) : MAX_PER_ITEM)
  const list = items ?? []
  const total = list.reduce((n, i) => n + Math.min(count(i), maxOf(i)), 0)
  const shown = list[sel] ?? list[0]
  const size = labelSize(sizeId || ctx?.sizeId || '50x25')

  async function print() {
    const lines = list.filter((i) => count(i) > 0)
    const over = lines.find((i) => count(i) > maxOf(i))
    if (over) return setMsg({ ok: false, text: `At most ${maxOf(over)} labels for ${over.name} ${over.size}.` })
    setBusy(true)
    const r = await run(() => window.api.stickers.print(lines.map((i) => ({
      variantId: i.variantId, qty: count(i),
      ...(i.serials ? { serials: i.serials.slice(0, count(i)) } : {}), ...(i.bunch ? { bunch: i.bunch.code } : {})
    })), size.id))
    setBusy(false)
    if (r) { setMsg({ ok: true, text: `Sent ${r.printed} label${r.printed === 1 ? '' : 's'} to the printer.` }); setTimeout(onClose, 900) }
  }

  return (
    <Modal title="Print Barcode Labels" wide onClose={onClose}>
      <style>{LABEL_CSS}</style>
      <div className="muted">One label per piece. Stick it on the tag; the billing scanner reads it.</div>
      {node}
      {items && !list.length ? <p className="muted" style={{ marginTop: 16 }}>Nothing to print.</p> : (
        <div className="lbl-grid">
          <div className="card rtable" style={{ boxShadow: 'none' }}>
            <table>
              <thead><tr><th>Item</th><th>Size</th><th style={{ width: 90 }}>Labels</th></tr></thead>
              <tbody>{list.map((i, n) => (
                <tr key={keyOf(i)} className={n === (sel < list.length ? sel : 0) ? 'sel' : ''} onClick={() => setSel(n)}>
                  <td><b>{i.name}</b>{i.colour && i.colour !== 'Plain' ? <small className="muted"> · {i.colour}</small> : null}{i.bunch ? <small className="muted"> · bunch of {i.bunch.qty}</small> : null}</td>
                  <td>{i.size}</td>
                  <td><input className="pin" type="number" min="0" max={maxOf(i)} aria-label={`Labels for ${i.name} ${i.size}`} value={qty[keyOf(i)] ?? ''}
                    onClick={(e) => e.stopPropagation()} onChange={(e) => { setMsg(null); setQty({ ...qty, [keyOf(i)]: e.target.value }) }} /></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div>
            <div className="f" style={{ marginTop: 0 }}><label htmlFor="lb-s">Label size</label>
              <select id="lb-s" value={size.id} onChange={(e) => setSizeId(e.target.value)}>{LABEL_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
            <div className="muted" style={{ marginBottom: 6 }}>Label preview</div>
            {shown && <div className="lblprev" aria-label="Label preview" dangerouslySetInnerHTML={{ __html: labelHtml(shown, size, shown.serials?.[0]) }} />}
            <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>Printer: {ctx ? (ctx.printer || 'asks when printing') : '…'}</div>
          </div>
        </div>
      )}
      <div className="lbl-foot">
        <button className="btn" onClick={onClose}>Skip</button>
        <span className="grow" />
        <button className="btn p" disabled={busy || !total || !ctx} onClick={() => void print()}>{busy ? 'Printing…' : `Print ${total} label${total === 1 ? '' : 's'}`}</button>
      </div>
    </Modal>
  )
}
