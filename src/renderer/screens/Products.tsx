import { useEffect, useState, type CSSProperties } from 'react'
import { formatRupees } from '@shared/money'
import type { CategoryDto, ProductListRow } from '@shared/catalogue'
import type { StaffPublic } from '@shared/types'
import { useChunk } from '../components/useChunk'
import { Garment } from '../components/Garment'
import { Icon } from '../components/Icon'
import { Kpi } from '../components/Parts'
import { TopTabs } from '../components/TopTabs'
import { useMsg } from '../ui'
import { colourOf } from '../colourDot'
import { CategoriesModal } from './CategoriesModal'
import { ImportModal } from './ImportModal'
import { EditProduct, NewProduct } from './ProductForm'

type Mode = { k: 'list' } | { k: 'new' } | { k: 'edit'; id: string }

export function Products({ user, intent, back: returnTo, onStickers, onPrintStickers }: { onPrintStickers?: () => void; user: StaffPublic; intent?: string; back?: { label: string; go: () => void }; onStickers: (variantIds: string[]) => void }) {
  const canEdit = user.role === 'owner' || user.role === 'manager'
  // intent 'new' = sent here by "+ New product" on Stock in: open the Add product form straight away
  const [mode, setMode] = useState<Mode>(intent === 'new' && canEdit ? { k: 'new' } : { k: 'list' })
  const [notice, setNotice] = useState<string | null>(null) // shown on the list after Save / Archive
  // the Add product form opened from another screen returns there (Back, or Save without stickers)
  const [returning, setReturning] = useState(intent === 'new' && !!returnTo)
  // intent 'q:<text>' = the top-bar search: the list opens already filtered by that text
  const searched = intent?.startsWith('q:') ? intent.slice(2) : ''
  // `stickers` = the items to print labels for: leave this screen for Print stickers with them in the list
  const back = (text?: string, stickers?: string[]) => {
    if (stickers?.length) return onStickers(stickers)
    if (returning && returnTo) return returnTo.go()
    setNotice(text ?? null); setMode({ k: 'list' })
  }

  // Add product is a popup over the list (or over the screen it was opened from: Back / the × return there)
  if (mode.k === 'new') return <><ProductList key="behind" canEdit={canEdit} notice={notice} onNew={() => undefined} onOpen={() => undefined} onStickers={onStickers} onPrintStickers={onPrintStickers} /><NewProduct onDone={back} backLabel={returning && returnTo ? 'Back to ' + returnTo.label : undefined} /></>
  if (mode.k === 'edit') return <EditProduct id={mode.id} canEdit={canEdit} onDone={back} />
  return <ProductList key="list" search={searched} canEdit={canEdit} notice={notice} onNew={() => { setReturning(false); setMode({ k: 'new' }) }} onOpen={(id) => setMode({ k: 'edit', id })} onStickers={onStickers} onPrintStickers={onPrintStickers} />
}

type Show = 'active' | 'archived'

function ProductList({ search = '', canEdit, notice, onNew, onOpen, onStickers, onPrintStickers }: { onPrintStickers?: () => void; search?: string; canEdit: boolean; notice: string | null; onNew: () => void; onOpen: (id: string) => void; onStickers: (variantIds: string[]) => void }) {
  const [rows, setRows] = useState<ProductListRow[]>([])
  const [cats, setCats] = useState<CategoryDto[]>([])
  const [q, setQ] = useState(search)
  const [cat, setCat] = useState('')
  const [show, setShow] = useState<Show>('active')
  const [dlg, setDlg] = useState<'cats' | 'import' | null>(null)
  const [tick, setTick] = useState(0) // bump to reload after a dialog changed data
  const { run, setMsg, node } = useMsg()
  const archived = show === 'archived'

  useEffect(() => { void run(() => window.api.catalogue.categories()).then((c) => c && setCats(c)) }, [run, tick])
  useEffect(() => { let stale = false; void run(() => window.api.catalogue.products(q, cat, archived)).then((r) => { if (r && !stale) setRows(r) }); return () => { stale = true } }, [q, cat, archived, run, tick])

  const { shown, more } = useChunk(rows, `${q}|${cat}|${show}`)
  const all = rows.flatMap((p) => p.variants)
  const low = all.filter((v) => v.stock > 0 && v.stock <= v.minStock).length
  const out = all.filter((v) => v.stock <= 0).length

  return (
    <>
      <div className="head">
        <h1>Products</h1>
        {(canEdit || onPrintStickers) && (
          <div className="row">
            {canEdit && <>
              <button className="btn" onClick={() => setDlg('cats')}>Categories</button>
              <button className="btn" onClick={() => setDlg('import')}>Import from Excel</button>
              <button className="btn p" onClick={onNew}><Icon name="plus" />Add product</button>
            </>}
            {onPrintStickers && <button className="btn p" onClick={onPrintStickers}><Icon name="print" />Reprint stickers</button>}
          </div>
        )}
      </div>
      {notice && <div className="banner good" role="status">{notice}</div>}
      {node}
      {dlg === 'cats' && <CategoriesModal onClose={() => { setDlg(null); setTick((t) => t + 1) }} />}
      {dlg === 'import' && <ImportModal onClose={() => setDlg(null)} onStickers={onStickers} onDone={(text) => { setDlg(null); setTick((t) => t + 1); setMsg({ ok: true, text }) }} />}
      <div className="kpis">
        <Kpi label={archived ? 'Archived products' : 'Products'} value={rows.length} format={String} note={`${all.length} sizes and colours`} />
        <Kpi label="Pieces in stock" value={rows.reduce((a, p) => a + Math.max(0, p.stock), 0)} format={(n) => n.toLocaleString('en-IN')} note={`${new Set(rows.map((p) => p.categoryId)).size} categories`} />
        <Kpi label="Low-stock variants" value={low} format={String} note="Reorder soon" tone="bad" />
        <Kpi label="Out of stock" value={out} format={String} note="Variants at zero" tone="bad" />
      </div>
      <div className="row stbar">
        <label className="search" style={{ minWidth: 260 }}><Icon name="srch" /><input id="pq" aria-label="Search" placeholder="Search name, category, colour…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <select id="pc" aria-label="Category" className="catsel" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {canEdit && <TopTabs label="Show" value={show} options={[['active', 'Active'], ['archived', 'Archived']] as const} onChange={setShow} />}
      </div>
      {archived && <div className="banner">Showing archived products only. They are hidden from billing and stock. Open one to restore it.</div>}
      {rows.length ? (
        <div className="sgrid">
          {shown.map((p, k) => <ProductCard key={p.id} p={p} i={Math.min(k % 40, 10)} canEdit={canEdit} onOpen={onOpen} />)}
          {more}
        </div>
      ) : (
        <div className="empty">{archived ? 'No archived products.' : q || cat ? 'No products match.' : canEdit ? 'No products yet. Click "Add product" to start.' : 'No products yet. Ask the owner or manager to add them.'}</div>
      )}
    </>
  )
}

/** One product: photo, price, a dot per colour, and the pieces in stock for each size (of the chosen colour, or all colours). */
function ProductCard({ p, i, canEdit, onOpen }: { p: ProductListRow; i: number; canEdit: boolean; onOpen: (id: string) => void }) {
  const [colour, setColour] = useState('') // '' = all colours together
  const [photos, setPhotos] = useState<Record<string, string>>({})
  useEffect(() => {
    let stale = false
    void window.api.catalogue.photos(p.id).then((ph) => { if (!stale) setPhotos(Object.fromEntries(ph.filter((x) => x.dataUrl).map((x) => [x.colour, x.dataUrl!]))) }, () => undefined)
    return () => { stale = true }
  }, [p.id])

  // a chosen colour shows only its own photo; "all colours" shows the first photo there is
  const photo = (colour ? photos[colour] : photos[p.colours.find((c) => photos[c]) ?? '']) ?? null
  const sizes = p.sizes.map((size) => {
    const vs = p.variants.filter((v) => v.size === size && (!colour || v.colour === colour))
    return { size, stock: vs.reduce((a, v) => a + Math.max(0, v.stock), 0), low: vs.some((v) => v.stock <= v.minStock) }
  })
  const named = p.colours.filter(Boolean)
  const open = canEdit ? () => onOpen(p.id) : undefined
  return (
    <div className={`card sc lift${canEdit ? ' click' : ''}`} style={{ '--i': i } as CSSProperties} role={canEdit ? 'button' : undefined} tabIndex={canEdit ? 0 : undefined}
      onClick={open} onKeyDown={open ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open() } } : undefined}>
      <div className="ph">{photo ? <img src={photo} alt="" /> : <Garment kind={p.categoryIcon} colour={colour || p.colours[0]} size={96} />}</div>
      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <div className="grow"><b className="scn">{p.name}</b>{p.internalName && <div className="sub" title="Internal name">{p.internalName}</div>}<div className="muted" style={{ fontSize: 12 }}>{[p.brand, p.categoryName].filter(Boolean).join(' · ')} · {p.stock} pcs</div></div>
        <b className="num">{formatRupees(p.mrp)}</b>
      </div>
      {named.length > 0 && (
        <div className="sws" onClick={(e) => e.stopPropagation()}>
          {named.map((c) => <button key={c} type="button" title={c} aria-label={c} aria-pressed={c === colour} style={{ background: colourOf(c) }} onClick={() => setColour(c === colour ? '' : c)} />)}
          <span className="cc">{colour || (named.length === 1 ? '1 colour' : `${named.length} colours`)}</span>
        </div>
      )}
      <div className="mx" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(sizes.length, 1), 4)},1fr)` }}>
        {sizes.map((z) => <div key={z.size} className={z.low ? 'lo' : undefined}><small>{z.size}</small>{z.stock}</div>)}
      </div>
      {canEdit && p.cost !== null && <div className="sub">Cost {p.cost === p.costMax ? formatRupees(p.cost) : `${formatRupees(p.cost)} – ${formatRupees(p.costMax!)}`}</div>}
    </div>
  )
}
