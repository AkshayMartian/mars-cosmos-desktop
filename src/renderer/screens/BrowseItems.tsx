import { useEffect, useState, type CSSProperties } from 'react'
import { formatRupees } from '@shared/money'
import type { CategoryDto, ProductDetail, ProductListRow } from '@shared/catalogue'
import type { SellableVariant } from '@shared/billing'
import { Icon } from '../components/Icon'
import { motionOff } from '../appearance'

/*
 * Billing: pick items without scanning. Category pills, then product tiles; hover shows the sizes, a click on a size puts that item
 * on the bill through Billing's own add (so stock checks and serial numbers work exactly as when scanning).
 */
export function BrowseItems({ onPick }: { onPick: (v: SellableVariant) => void }) {
  const [cats, setCats] = useState<CategoryDto[]>([])
  const [cat, setCat] = useState('')
  const [items, setItems] = useState<ProductListRow[] | null>(null)
  useEffect(() => { void window.api.catalogue.categories().then(setCats, () => undefined) }, [])
  useEffect(() => {
    let stale = false
    setItems(null)
    void window.api.catalogue.products('', cat).then((p) => { if (!stale) setItems(p.filter((x) => x.stock > 0)) }, () => { if (!stale) setItems([]) })
    return () => { stale = true }
  }, [cat])

  return (
    <div className="browse">
      <div className="hd"><h3>Browse items</h3><span className="sub">Hover an item, pick the size</span></div>
      <div className="cats" role="group" aria-label="Category">
        <button type="button" className="cat" aria-pressed={cat === ''} onClick={() => setCat('')}>All items</button>
        {cats.map((c) => <button key={c.id} type="button" className="cat" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}
      </div>
      {items === null ? <div className="empty">Loading…</div> : items.length ? (
        <div className="pgrid">
          {items.map((p, k) => <ProductTile key={p.id} p={p} i={Math.min(k, 12)} onPick={onPick} />)}
        </div>
      ) : <div className="empty">No items in stock here.</div>}
    </div>
  )
}

function ProductTile({ p, i, onPick }: { p: ProductListRow; i: number; onPick: (v: SellableVariant) => void }) {
  const [photo, setPhoto] = useState<string | null>(null)
  const [detail, setDetail] = useState<ProductDetail | null>(null)
  const [colour, setColour] = useState(p.colours[0] ?? '')
  useEffect(() => { void window.api.catalogue.photos(p.id).then((ph) => setPhoto(ph.find((x) => x.colour === colour)?.dataUrl ?? ph.find((x) => x.dataUrl)?.dataUrl ?? null), () => undefined) }, [p.id, colour])
  // the sizes need each item's stock: read once, when the pointer first comes over the tile
  const load = () => { if (!detail) void window.api.catalogue.product(p.id).then(setDetail, () => undefined) }
  const variantFor = (size: string) => detail?.variants.find((v) => v.size === size && v.colour === colour)

  async function pick(size: string, e: React.MouseEvent<HTMLElement>) {
    const v = variantFor(size)
    if (!v) return
    const tile = e.currentTarget.closest('.prod')?.querySelector<HTMLElement>('.ph') ?? null // read before the await: the event is gone after it
    const [sv] = await window.api.billing.variants([v.id]).catch(() => [])
    if (!sv) return
    fly(tile)
    onPick(sv)
  }

  return (
    <div className="card prod lift" style={{ '--i': i } as CSSProperties} onMouseEnter={load} onFocus={load}>
      <div className="ph">
        {p.stock <= 3 && <span className="badge">Low</span>}
        {photo ? <img src={photo} alt="" /> : <Icon name="shirt" size={64} />}
        <div className="szs">
          {p.sizes.map((s) => {
            const v = variantFor(s)
            const out = !!detail && (!v || v.stock <= 0)
            return <button key={s} type="button" disabled={!detail || out} className={out ? 'x' : undefined} onClick={(e) => void pick(s, e)}>{s}</button>
          })}
        </div>
      </div>
      <div className="nm">{p.name}</div>
      <div className="pr"><span className="num">{formatRupees(p.mrp)}</span><span className="sub" style={{ marginLeft: 'auto' }}>{p.stock} in stock</span></div>
      {p.colours.length > 1 && (
        <div className="cols-pick">{p.colours.map((c) => <button key={c} type="button" aria-pressed={c === colour} onClick={() => setColour(c)}>{c}</button>)}</div>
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
