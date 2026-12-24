import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useChunk } from '../components/useChunk'
import { formatRupees } from '@shared/money'
import type { CategoryDto, ProductDetail, ProductListRow } from '@shared/catalogue'
import type { SellableVariant } from '@shared/billing'
import { Garment } from '../components/Garment'
import { motionOff } from '../appearance'
import { colourOf } from '../colourDot'
import { Modal } from '../ui'

/** Billing's left column: All items, then every category. */
export function Categories({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [cats, setCats] = useState<CategoryDto[]>([])
  useEffect(() => { void window.api.catalogue.categories().then(setCats, () => undefined) }, [])
  return (
    <div className="cats" role="group" aria-label="Category">
      <button type="button" className="cat" style={{ '--i': 0 } as CSSProperties} aria-pressed={value === ''} onClick={() => onChange('')}>All items</button>
      {cats.map((c, i) => <button key={c.id} type="button" className="cat" style={{ '--i': Math.min(i + 1, 12) } as CSSProperties} aria-pressed={value === c.id} onClick={() => onChange(c.id)}>{c.name}</button>)}
    </div>
  )
}

/*
 * Billing: pick items without scanning. Product tiles of the chosen category; hover shows the sizes, a click on a size puts that
 * item on the bill through Billing's own add (so stock checks and serial numbers work exactly as when scanning).
 */
export function BrowseItems({ cat, query = '', onPick, fallback }: { cat: string; query?: string; onPick: (v: SellableVariant) => void; fallback?: ReactNode }) {
  const [items, setItems] = useState<ProductListRow[] | null>(null)
  // a saved bill takes stock off: the tiles are read again, so a sold-out item does not stay on screen
  const [sales, setSales] = useState(0)
  useEffect(() => {
    const f = () => setSales((n) => n + 1)
    window.addEventListener('mars:sale-saved', f)
    return () => window.removeEventListener('mars:sale-saved', f)
  }, [])
  useEffect(() => setItems(null), [cat, query]) // "Loading…" for a new list only, not for the re-read after a sale
  useEffect(() => {
    let stale = false
    void window.api.catalogue.products(query, cat).then((p) => { if (!stale) setItems(p.filter((x) => x.stock > 0)) }, () => { if (!stale) setItems([]) })
    return () => { stale = true }
  }, [cat, query, sales])

  const { shown, more } = useChunk(items ?? [], cat + query, 24)

  return items === null ? <div className="empty">Loading…</div> : items.length ? (
    <div className="pgrid">
      {shown.map((p, k) => <ProductTile key={`${p.id}:${sales}`} p={p} i={Math.min(k % 24, 12)} onPick={onPick} />)}
      {more}
    </div>
  ) : fallback ?? <div className="empty">{query ? 'No item in stock matches this search.' : 'No items in stock here.'}</div>
}

function ProductTile({ p, i, onPick }: { p: ProductListRow; i: number; onPick: (v: SellableVariant) => void }) {
  const [photo, setPhoto] = useState<string | null>(null)
  const [detail, setDetail] = useState<ProductDetail | null>(null)
  const [colour, setColour] = useState(p.colours[0] ?? '')
  useEffect(() => {
    let stale = false
    // only this colour's own photo: a colour without one shows the drawn garment
    void window.api.catalogue.photos(p.id).then((ph) => { if (!stale) setPhoto(ph.find((x) => x.colour === colour)?.dataUrl ?? null) }, () => undefined)
    return () => { stale = true }
  }, [p.id, colour])
  // the sizes need each item's stock: read once, when the pointer first comes over the tile
  const load = () => { if (!detail) void window.api.catalogue.product(p.id).then(setDetail, () => undefined) }
  const variantFor = (size: string) => detail?.variants.find((v) => v.size === size && v.colour === colour)

  /** true once the stock is read and this colour + size has some; until then every size and colour is listed */
  const has = (c: string, size?: string) => !detail || detail.variants.some((v) => v.colour === c && (size === undefined || v.size === size) && v.stock > 0)
  // the shown colour is sold out: move to one that is not
  useEffect(() => {
    if (detail && !has(colour)) setColour(p.colours.find((c) => has(c)) ?? colour)
  }, [detail]) // eslint-disable-line react-hooks/exhaustive-deps

  const [open, setOpen] = useState(false)
  const tileRef = useRef<HTMLDivElement>(null)
  /** a click on the tile reads the stock and opens the size popup */
  const openSizes = () => { load(); setOpen(true) }

  async function pick(size: string) {
    const v = variantFor(size)
    if (!v) return
    const from = tileRef.current?.querySelector<HTMLElement>('.ph') ?? null
    const [sv] = await window.api.billing.variants([v.id]).catch(() => [])
    if (!sv) return
    setOpen(false)
    fly(from)
    onPick(sv)
  }
  const stockOf = (size: string) => variantFor(size)?.stock ?? 0

  return (
    <div ref={tileRef} className="card prod lift" role="button" tabIndex={0} style={{ '--i': i } as CSSProperties} onMouseEnter={load} onFocus={load}
      onClick={openSizes} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSizes() } }}>
      <div className="ph">
        {p.stock <= 3 && <span className="badge">Low</span>}
        {photo ? <img src={photo} alt="" /> : <Garment kind={p.categoryIcon} colour={colour} size={96} />}
      </div>
      <div className="nm">{p.name}</div>
      <div className="pr" title={`${p.stock} in stock`}>
        <span className="num">{formatRupees(p.mrp)}</span>
        {/* one dot per colour: a click shows that colour's photo and sizes */}
        <span className="sw" role="group" aria-label="Colour">
          {p.colours.filter((c) => has(c)).map((c) => <button key={c} type="button" title={c} aria-label={c} aria-pressed={c === colour} style={{ background: colourOf(c) }} onClick={(e) => { e.stopPropagation(); setColour(c) }} />)}
        </span>
      </div>
      {open && (
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><Modal title={p.name} onClose={() => setOpen(false)}>
          <div className="muted">{formatRupees(p.mrp)} · choose size</div>
          {p.colours.length > 1 && (
            <div className="sw szcol" role="group" aria-label="Colour">
              {p.colours.filter((c) => has(c)).map((c) => <button key={c} type="button" title={c} aria-label={c} aria-pressed={c === colour} style={{ background: colourOf(c) }} onClick={() => setColour(c)} />)}
              <span className="muted">{colour}</span>
            </div>
          )}
          <div className="szb">
            {p.sizes.map((z) => (
              <button key={z} type="button" disabled={!detail || stockOf(z) <= 0} onClick={() => void pick(z)}>
                {z}<small>{!detail ? '…' : stockOf(z) > 0 ? `${stockOf(z)} in stock` : 'Out'}</small>
              </button>
            ))}
          </div>
        </Modal></div>
      )}
    </div>
  )
}

/** The picture flies from the tile into the bill (skipped when motion is off). */
function fly(from: HTMLElement | null) {
  const to = document.querySelector<HTMLElement>('[data-cart]')
  if (!from || !to || motionOff()) return
  const a = from.getBoundingClientRect()
  const b = to.getBoundingClientRect()
  const f = document.createElement('div')
  f.className = 'fly'
  f.innerHTML = from.innerHTML
  Object.assign(f.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' })
  document.body.appendChild(f)
  f.animate(
    [{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${b.left + b.width / 2 - a.left - a.width / 2}px,${b.top + 60 - a.top - a.height / 2}px) scale(.18)`, opacity: 0.4 }],
    { duration: 520, easing: 'cubic-bezier(.5,0,.3,1)' }
  ).onfinish = () => f.remove()
}
