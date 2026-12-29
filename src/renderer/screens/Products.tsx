import { useEffect, useState } from 'react'
import { formatRupees } from '@shared/money'
import type { ProductListRow } from '@shared/catalogue'
import type { StaffPublic } from '@shared/types'
import { useChunk } from '../components/useChunk'
import { Garment } from '../components/Garment'
import { Icon } from '../components/Icon'
import { useMsg } from '../ui'
import { EditProduct, NewProduct } from './ProductForm'
import { ImportModal } from './ImportModal'

type Mode = { k: 'list' } | { k: 'new' } | { k: 'edit'; id: string }

export function Products({ user, intent, back: returnTo, onStickers, onPurchase }: { onPurchase: () => void; user: StaffPublic; intent?: string; back?: { label: string; go: () => void }; onStickers: (variantIds: string[]) => void }) {
  const canEdit = user.role === 'owner' || user.role === 'manager'
  // intent 'new' = sent here by "+ New product" on Stock in: open the Add product form straight away
  const [mode, setMode] = useState<Mode>(intent === 'new' && canEdit ? { k: 'new' } : { k: 'list' })
  const [notice, setNotice] = useState<string | null>(null) // shown on the list after Save / Archive
  // the Add product form opened from another screen returns there (Back, or Save without stickers)
  const [returning] = useState(intent === 'new' && !!returnTo)
  // intent 'q:<text>' = the top-bar search: the list opens already filtered by that text
  const searched = intent?.startsWith('q:') ? intent.slice(2) : ''
  // `stickers` = the items to print labels for: leave this screen for Print stickers with them in the list
  const back = (text?: string, stickers?: string[]) => {
    if (stickers?.length) return onStickers(stickers)
    if (returning && returnTo) return returnTo.go()
    setNotice(text ?? null); setMode({ k: 'list' })
  }

  // Add product is a popup over the list (or over the screen it was opened from: Back / the × return there)
  if (mode.k === 'new') return <><ProductList key="behind" canEdit={canEdit} notice={notice} onOpen={() => undefined} onPurchase={() => undefined} onStickers={onStickers} /><NewProduct onDone={back} backLabel={returning && returnTo ? 'Back to ' + returnTo.label : undefined} /></>
  if (mode.k === 'edit') return <EditProduct id={mode.id} canEdit={canEdit} onDone={back} />
  return <ProductList key="list" search={searched} canEdit={canEdit} notice={notice} onOpen={(id) => setMode({ k: 'edit', id })} onPurchase={onPurchase} onStickers={onStickers} />
}

type Show = 'all' | 'low' | 'out'

/** The Items screen as in the prototype: four figures, search and All / Low stock / Out of stock, and a table with the stock of every size. */
function ProductList({ search = '', canEdit, notice, onOpen, onStickers, onPurchase }: { search?: string; canEdit: boolean; notice: string | null; onOpen: (id: string) => void; onStickers: (variantIds: string[]) => void; onPurchase: () => void }) {
  const [rows, setRows] = useState<ProductListRow[]>([])
  const [q, setQ] = useState(search)
  const [show, setShow] = useState<Show>('all')
  const [importing, setImporting] = useState(false)
  const [imported, setImported] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const { run, node } = useMsg()

  useEffect(() => { let stale = false; void run(() => window.api.catalogue.products(q, '', false)).then((r) => { if (r && !stale) setRows(r) }); return () => { stale = true } }, [q, run, tick])

  const isLow = (v: ProductListRow['variants'][number]) => v.stock > 0 && v.stock <= v.minStock
  const shownRows = rows.filter((p) => show === 'low' ? p.variants.some(isLow) : show === 'out' ? p.variants.some((v) => v.stock <= 0) : true)
  const { shown, more } = useChunk(shownRows, `${q}|${show}`)
  const all = rows.flatMap((p) => p.variants)
  const pieces = rows.reduce((a, p) => a + Math.max(0, p.stock), 0)
  const costs = all.every((v) => v.cost !== null)
  const value = all.reduce((a, v) => a + Math.max(0, v.stock) * (v.cost ?? 0), 0)
  const lowOrOut = all.filter((v) => v.stock <= v.minStock).length

  return (
    <div className="rpage">
      {(imported ?? notice) && <div className="banner good" role="status">{imported ?? notice}</div>}
      {node}
      <div className="rstats">
        <div className="card rstat"><small>Items</small><b>{rows.length}</b></div>
        <div className="card rstat"><small>Pieces in stock</small><b>{pieces.toLocaleString('en-IN')}</b></div>
        <div className="card rstat"><small>Stock value (at purchase price)</small><b>{costs ? formatRupees(value) : '—'}</b></div>
        <div className="card rstat"><small>Low or out of stock</small><b style={{ color: 'var(--bad)' }}>{lowOrOut}</b></div>
      </div>
      <div className="row rbar">
        <div className="pfield"><Icon name="srch" /><input id="pq" aria-label="Search" placeholder="Search item or code…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="rseg" role="tablist" aria-label="Show">
          {([['all', 'All'], ['low', 'Low stock'], ['out', 'Out of stock']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={show === k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l}</button>)}
        </div>
        <span className="grow" />
        {canEdit && <button className="btn" onClick={() => setImporting(true)}><Icon name="box" />Import from Excel</button>}
        {canEdit && <button className="btn p" onClick={onPurchase}><Icon name="plus" />Add Purchase Bill</button>}
      </div>
      <div className="card rtable">
        <table>
          <thead><tr><th>Item</th><th>Category</th>{canEdit && <th>Purchase Price</th>}<th>Sales Price</th>{canEdit && <th>Margin</th>}<th>Stock by size</th><th>Total</th><th>Colours</th><th /></tr></thead>
          <tbody>
            {shown.length ? shown.map((p) => <ProductRow key={p.id} p={p} canEdit={canEdit} onOpen={onOpen} onStickers={onStickers} onPurchase={onPurchase} />)
              : <tr><td colSpan={canEdit ? 9 : 7} className="empty">{q || show !== 'all' ? 'No items match.' : canEdit ? 'No items yet. Add a purchase bill to start.' : 'No items yet. Ask the owner or manager to add them.'}</td></tr>}
          </tbody>
        </table>
        {more}
      </div>
      {importing && <ImportModal onClose={() => setImporting(false)} onDone={(t) => { setImporting(false); setImported(t); setTick((n) => n + 1) }} onStickers={(ids) => { setImporting(false); onStickers(ids) }} />}
    </div>
  )
}

function ProductRow({ p, canEdit, onOpen, onStickers, onPurchase }: { p: ProductListRow; canEdit: boolean; onOpen: (id: string) => void; onStickers: (variantIds: string[]) => void; onPurchase: () => void }) {
  const sizes = p.sizes.map((size) => {
    const vs = p.variants.filter((v) => v.size === size)
    return { size, stock: vs.reduce((a, v) => a + Math.max(0, v.stock), 0), low: vs.some((v) => v.stock > 0 && v.stock <= v.minStock) }
  })
  const named = p.colours.filter(Boolean)
  const margin = p.cost !== null && p.cost > 0 && p.mrp > 0 ? Math.round(((p.mrp - p.cost) / p.mrp) * 100) : null
  return (
    <tr className={canEdit ? 'hv click' : 'hv'} onClick={canEdit ? () => onOpen(p.id) : undefined}>
      <td><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span className="th"><Garment kind={p.categoryIcon} colour={p.colours[0]} size={30} /></span><div><b>{p.name}</b>{(p.internalName || p.brand) && <div className="muted" style={{ fontSize: 12 }}>{p.internalName || p.brand}</div>}</div></div></td>
      <td>{p.categoryName}</td>
      {canEdit && <td>{p.cost !== null ? (p.cost === p.costMax ? formatRupees(p.cost) : `${formatRupees(p.cost)} – ${formatRupees(p.costMax!)}`) : '—'}</td>}
      <td><b>{formatRupees(p.mrp)}</b></td>
      {canEdit && <td>{margin !== null ? <span className={`chip ${margin > 0 ? 'good' : 'bad'}`}>{margin}%</span> : '—'}</td>}
      <td>{sizes.map((z) => <span key={z.size} className={`sz${z.stock === 0 ? ' o' : z.low ? ' lo' : ''}`}>{z.size} · {z.stock}</span>)}</td>
      <td><b>{Math.max(0, p.stock)}</b></td>
      <td>{named.length || <span className="muted">None yet</span>}</td>
      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
        <button className="btn sm" onClick={() => onStickers(p.variants.filter((v) => v.stock > 0).map((v) => v.id))} disabled={!p.variants.some((v) => v.stock > 0)}>Barcode</button>{canEdit && <>{' '}<button className="btn sm" onClick={onPurchase}>Purchase</button></>}
      </td>
    </tr>
  )
}
