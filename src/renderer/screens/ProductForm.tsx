import { useCallback, useEffect, useRef, useState } from 'react'
import { gstRate } from '@shared/calc'
import { formatRupees, toPaise, cleanAmountInput, discountedPrice, type DiscountKind } from '@shared/money'
import type { CategoryDto, ProductDetail, ProductPhotoDto, ProductPurchaseRow, SupplierDto } from '@shared/catalogue'
import { SupplierModal } from './SupplierModal'
import { QuickAddCategory } from './CategoriesModal'
import { Garment } from '../components/Garment'
import { ChipSelect } from '../components/ChipSelect'
import { colourLabel, colourOf, setShades } from '../colourDot'
import { ColourPalette } from '../components/ColourPalette'
import { BillFileField, type BillFile, fmtDay, Modal, num, pickPhoto, useMsg } from '../ui'
import { SavedPopup } from '../components/SavedPopup'
import { SupplierDetails } from '../components/SupplierDetails'


/** One colour's photo: shown in its row on the right-hand panel. */
interface ColourPhoto { colour: string; dataUrl: string | null; fileName: string | null }

/**
 * Right-hand panel: one photo row per colour (rows come from the Colours field), then the action buttons.
 * Each row: thumbnail, colour, file name, Add photo (Change once there is one) and ✕ to remove. All sizes of a colour share its photo.
 */
function PhotosPanel({ rows, editable, onAdd, onRemove, children, bare, kind }: {
  rows: ColourPhoto[]; editable: boolean; onAdd: (colour: string) => void; onRemove: (colour: string) => void; children?: React.ReactNode; bare?: boolean; kind?: string
}) {
  return (
    <div className={bare ? 'photos-bare' : 'panel'}>
      {bare ? <label className="qlab">Photos <span className="muted">· optional, one per colour, you can add them later</span></label> : <h2>Photos</h2>}
      {rows.length ? (
        <div className="photo-rows">
          {rows.map((r) => (
            <div className="photo-row" key={r.colour}>
              <div className="thumb">{r.dataUrl ? <img src={r.dataUrl} alt={`${r.colour} photo`} /> : kind ? <Garment kind={kind} colour={r.colour} size={34} /> : null}</div>
              <div className="photo-name">
                <b>{colourLabel(r.colour)}</b>
                <div className="sub" title={r.fileName ?? undefined}>{r.fileName ?? 'No photo'}</div>
              </div>
              {editable && (
                <>
                  <button className="btn sm" onClick={() => onAdd(r.colour)}>{r.dataUrl ? 'Change' : 'Add photo'}</button>
                  {r.dataUrl && <button className="btn sm" aria-label={`Remove ${r.colour} photo`} onClick={() => onRemove(r.colour)}>✕</button>}
                </>
              )}
            </div>
          ))}
        </div>
      ) : <div className="hint">Type the colours to add a photo for each.</div>}
      <div className="hint">Optional. One photo per colour, shared by all its sizes. Kept on this PC, resized to 1,200 px.</div>
      {children && <div className="row" style={{ marginTop: 8 }}>{children}</div>}
    </div>
  )
}

/** Ready choices for the Sizes and Colours boxes; the ones the shop has already used are added to them. */
const SIZE_CHOICES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '28', '30', '32', '34', '36', '38', '40', '42', '44', '6', '7', '8', '9', '10', '11', 'Free']
const COLOUR_CHOICES = ['Black', 'White', 'Blue', 'Navy', 'Sky', 'Grey', 'Red', 'Maroon', 'Green', 'Olive', 'Yellow', 'Mustard', 'Orange', 'Pink', 'Purple', 'Brown', 'Tan', 'Beige', 'Cream', 'Multi']
const withUsed = (ready: string[], used: string[]): string[] => {
  const known = new Set(ready.map((x) => x.toLowerCase()))
  return [...ready, ...used.filter((u) => u && !known.has(u.toLowerCase()) && !!known.add(u.toLowerCase()))]
}

const split = (s: string): string[] => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))]

export function NewProduct({ onDone, backLabel = 'Back to products' }: { onDone: (notice?: string, stickers?: string[]) => void; backLabel?: string }) {
  const [cats, setCats] = useState<CategoryDto[]>([])
  const [used, setUsed] = useState<{ sizes: string[]; colours: string[] }>({ sizes: [], colours: [] })
  const [palette, setPalette] = useState(false)
  const [shadeNames, setShadeNames] = useState<string[]>([])
  const takeShades = useCallback((s: Record<string, string>) => { setShades(s); setShadeNames(Object.keys(s)) }, [])
  useEffect(() => { void window.api.catalogue.colourShades().then(takeShades, () => undefined) }, [takeShades])
  useEffect(() => {
    void window.api.catalogue.products('').then((list) => setUsed({ sizes: list.flatMap((x) => x.sizes), colours: list.flatMap((x) => x.colours) }), () => undefined)
  }, [])
  const [f, setF] = useState({ name: '', internalName: '', brand: '', categoryId: '', mrp: '', sale: '', cost: '', sizes: 'S, M, L, XL', colours: 'Blue' })
  /** discount on the MRP: while one is typed it decides the sale price */
  const [discKind, setDiscKind] = useState<DiscountKind>('percent')
  const [discIn, setDiscIn] = useState('')
  const [grid, setGrid] = useState<Record<string, string>>({})
  const [photos, setPhotos] = useState<Record<string, { file: string; dataUrl: string; name: string }>>({}) // by colour
  const [busy, setBusy] = useState(false)
  /** GST % typed for this product. Starts as the category's fixed rate; empty = follow the category (auto: by price) */
  const [gstIn, setGstIn] = useState('')
  /** pieces per bunch: the opening stock is packed in bunches of this size, each with ONE barcode (empty = all single pieces) */
  const [bunchIn, setBunchIn] = useState('')
  /** GST switch: on = the rate box can be edited; off = no GST on this product (0%) and the box is locked. Off by default when adding. */
  const [gstOn, setGstOn] = useState(false)
  /** optional: who the opening stock came from; with one chosen, the opening stock is saved as a purchase from them */
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([])
  const [supplierId, setSupplierId] = useState('')
  const [supplierBill, setSupplierBill] = useState('')
  const [billFile, setBillFile] = useState<BillFile | null>(null)
  const [saved, setSaved] = useState<{ notice: string; stickers?: string[] } | null>(null)
  const [supDlg, setSupDlg] = useState(false)
  const [addCat, setAddCat] = useState(false)
  const { run, setMsg, node } = useMsg()

  useEffect(() => {
    void run(() => window.api.catalogue.categories()).then((c) => { if (c) { setCats(c); setF((x) => ({ ...x, categoryId: x.categoryId || c[0]?.id || '' })) } })
  }, [run])
  const loadSuppliers = useCallback(() => window.api.stock.suppliers().then(setSuppliers).catch(() => undefined), [])
  useEffect(() => { void loadSuppliers() }, [loadSuppliers])

  const sizes = split(f.sizes)
  const colours = split(f.colours)
  // A photo belongs to a colour: if the colour is removed from the Colours field its photo row goes with it.
  const photoRows: ColourPhoto[] = colours.map((c) => ({ colour: c, dataUrl: photos[c]?.dataUrl ?? null, fileName: photos[c]?.name ?? null }))
  const cat = cats.find((c) => c.id === f.categoryId)
  const discounted = discIn ? discountedPrice(toPaise(f.mrp), discKind, discIn) : null
  const discError = !discIn || discounted !== null ? '' : !toPaise(f.mrp) ? 'Enter the MRP first.' : discKind === 'percent' ? 'The discount must be under 100%.' : 'The discount must be less than the MRP.'
  const sale = discIn ? (discounted === null ? '' : String(discounted / 100)) : f.sale
  const saleError = toPaise(f.mrp) > 0 && toPaise(sale) > toPaise(f.mrp) ? 'The sale price cannot be more than the MRP.' : ''
  const gst = cat ? gstRate('regular', cat, toPaise(sale || f.mrp)) : 0
  useEffect(() => { setGstIn(cat?.mode === 'fixed' ? String(cat.rate) : ''); setGstOn((v) => cat?.mode === 'exempt' ? false : v) }, [cat?.id, cat?.mode, cat?.rate])
  const bunchSize = Math.floor(num(bunchIn))
  const cells = Object.values(grid).map((v) => Math.floor(num(v))).filter((n) => n > 0)
  const bunches = bunchSize >= 2 ? cells.reduce((a, n) => a + Math.floor(n / bunchSize), 0) : 0
  const singles = cells.reduce((a, n) => a + (bunchSize >= 2 ? n % bunchSize : n), 0)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  /** the rate to store on the product: only when typed and different from what the category already gives */
  function gstOverride(): number | null {
    if (!gstOn) return cat?.mode === 'exempt' ? null : 0
    if (gstIn.trim() === '') return null
    const n = Number(gstIn)
    return cat?.mode === 'fixed' && n === cat.rate ? null : n
  }

  async function save(printStickers: boolean) {
    if (discError || saleError) return setMsg({ ok: false, text: discError || saleError })
    setBusy(true)
    const opening: Record<string, number> = {}
    for (const [k, v] of Object.entries(grid)) if (num(v) > 0) opening[k] = Math.floor(num(v))
    const r = await run(() => window.api.catalogue.create({
      name: f.name, internalName: f.internalName, brand: f.brand, categoryId: f.categoryId, mrp: toPaise(f.mrp), salePrice: toPaise(sale || f.mrp), discount: discIn ? { kind: discKind, value: Number(discIn) } : null,
      cost: toPaise(f.cost), sizes, colours, opening, trackSerials: true, gstRate: gstOverride(), bunchSize: bunchSize >= 2 ? bunchSize : null,
      ...(supplierId ? { supplierId, supplierBillNo: supplierBill, supplierBillFile: billFile?.file ?? null } : {}),
      photos: Object.fromEntries(colours.filter((c) => photos[c]).map((c) => [c, photos[c]!.file]))
    }))
    setBusy(false)
    if (r) setSaved({ notice: `Saved ${r.variantIds.length} items.`, stickers: printStickers ? r.variantIds : undefined }) // leave when the popup closes
  }

  return (
    <>
      <Modal title="Add product" wide onClose={() => { if (!saved) onDone() }}>
        <div className="sub" style={{ marginTop: -6 }}>Each size × colour becomes its own item with its own barcode.</div>
        {node}
        <div className="addp">
          <div className="row">
            <div className="f"><label htmlFor="e-name">Product name</label><input id="e-name" autoFocus value={f.name} onChange={set('name')} /></div>
            <div className="f"><label htmlFor="e-brand">Brand</label><input id="e-brand" value={f.brand} onChange={set('brand')} /></div>
          </div>
          <div className="f"><label htmlFor="e-int">Internal name (optional)</label><input id="e-int" maxLength={60} placeholder="Your own name or code, only your team sees it" value={f.internalName} onChange={set('internalName')} /></div>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="f">
              <label htmlFor="e-cat">Category</label>
              <select id="e-cat" value={f.categoryId} onChange={(e) => (e.target.value === '__new__' ? setAddCat(true) : set('categoryId')(e))}>
                {cats.map((c) => <option key={c.id} value={c.id}>{c.name} (HSN {c.hsn})</option>)}
                <option value="__new__">+ Add new category…</option>
              </select>
            </div>
            <div className="f">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label htmlFor="e-gst">GST %</label>
                <label htmlFor="e-gst-on" style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 500 }}>
                  <input id="e-gst-on" type="checkbox" checked={gstOn} onChange={(e) => setGstOn(e.target.checked)} style={{ width: 'auto' }} /> GST applies
                </label>
              </div>
              <input id="e-gst" type="number" min="0" max="28" step="1" disabled={!gstOn} value={gstOn ? gstIn : '0'} onChange={(e) => setGstIn(e.target.value)}
                placeholder={cat?.mode === 'auto' ? `Auto: ${gst}% at this price` : cat?.mode === 'exempt' ? 'Exempt (0%)' : ''} />
            </div>
          </div>
          <div className="hint" style={{ marginTop: -4, marginBottom: 8 }}>{!gstOn ? 'No GST on this product: bills show it at 0%.' : cat?.mode === 'auto' ? 'Leave empty to follow the category: 5% up to ₹2,500 per piece, else 18%.' : 'Taken from the category. Change it only for this product.'}</div>
          <div className="row">
            <div className="f"><label htmlFor="e-mrp">MRP ₹</label><input id="e-mrp" type="number" min="0" value={f.mrp} onChange={set('mrp')} /></div>
            <div className="f">
              <label htmlFor="e-disc">Discount (optional)</label>
              <div className="discf">
                <select aria-label="Discount type" value={discKind} onChange={(e) => { setDiscKind(e.target.value as DiscountKind); setDiscIn('') }}>
                  <option value="percent">%</option>
                  <option value="flat">Flat ₹</option>
                </select>
                <input id="e-disc" inputMode="decimal" placeholder={discKind === 'percent' ? 'e.g. 10' : 'e.g. 100'} value={discIn} onChange={(e) => setDiscIn(cleanAmountInput(e.target.value))} />
              </div>
            </div>
            <div className="f"><label htmlFor="e-sale">Sale price ₹</label><input id="e-sale" type="number" min="0" value={sale} onChange={(e) => { setDiscIn(''); set('sale')(e) }} /></div>
            <div className="f"><label htmlFor="e-cost">Cost ₹</label><input id="e-cost" type="number" min="0" value={f.cost} onChange={set('cost')} /></div>
          </div>
          {discError || saleError
            ? <div className="hint" role="alert" style={{ color: 'var(--bad-ink)' }}>{discError || saleError}</div>
            : discounted !== null && <div className="hint">{formatRupees(toPaise(f.mrp) - discounted)} off the MRP: it sells at <b>{formatRupees(discounted)}</b>.</div>}
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <ChipSelect id="e-sizes" label="Sizes" placeholder="Choose or type a size" value={sizes} options={withUsed(SIZE_CHOICES, used.sizes)} onChange={(v) => setF((x) => ({ ...x, sizes: v.join(', ') }))} />
            <ChipSelect id="e-cols" label="Colours" placeholder="Choose or type a colour" value={colours} options={withUsed(COLOUR_CHOICES, [...shadeNames, ...used.colours])} dot={colourOf} show={colourLabel}
              action={<button type="button" className="btn sm" onClick={() => setPalette(true)}>🎨 Palette</button>} onChange={(v) => setF((x) => ({ ...x, colours: v.join(', ') }))} />
          </div>
          <div className="hint" style={{ marginTop: 4 }}>Every piece gets its own serial number. Stickers carry the barcode and the serial, so Billing scans each piece and a piece cannot be sold twice.</div>
          <h2>Opening stock</h2>
          <div className="hint" style={{ marginBottom: 6 }}>Type the <b>number of pieces you have now</b> of each colour and size (for example 5). Leave a box empty, or 0, if you have none yet.</div>
          {sizes.length && colours.length ? (
            <>
              <div className="tw">
                <table className="grid-inp">
                  <thead><tr><th>Colour</th>{sizes.map((s) => <th key={s}>Size {s}</th>)}</tr></thead>
                  <tbody>
                    {colours.map((c) => (
                      <tr key={c}>
                        <td><b>{colourLabel(c)}</b></td>
                        {sizes.map((s) => (
                          <td key={s}><input type="number" min="0" placeholder="Qty" aria-label={`${c} ${s}: pieces in stock`} value={grid[`${c}|${s}`] ?? ''} onChange={(e) => setGrid({ ...grid, [`${c}|${s}`]: e.target.value })} /></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="row" style={{ alignItems: 'flex-end', marginTop: 8 }}>
                <div className="f"><label htmlFor="e-sup">Supplier (optional)</label>
                  <select id="e-sup" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    <option value="">No supplier</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select></div>
                <button className="btn" type="button" onClick={() => setSupDlg(true)}>+ Supplier</button>
                <div className="f"><label htmlFor="e-supbill">Supplier bill no</label><input id="e-supbill" disabled={!supplierId} value={supplierBill} onChange={(e) => setSupplierBill(e.target.value)} /></div>
                <BillFileField disabled={!supplierId} value={billFile} onChange={setBillFile} onError={(text) => setMsg({ ok: false, text })} />
              </div>
              {suppliers.filter((s) => s.id === supplierId).map((s) => <SupplierDetails key={s.id} s={s} />)}
              <div className="hint">{supplierId ? 'The opening stock is saved as a purchase from this supplier. It shows under Bought from on the product.' : 'Pick the supplier these pieces came from, if you know it. You can leave it empty.'}</div>
              <div className="hint">{sizes.length * colours.length} items will be created. Pieces in opening stock: <b>{colours.reduce((sum, c) => sum + sizes.reduce((n, s) => n + (Number(grid[`${c}|${s}`]) || 0), 0), 0)}</b>.</div>
              <div className="f" style={{ maxWidth: 320, marginTop: 8 }}>
                <label htmlFor="e-bunch">Pieces per bunch (optional)</label>
                <input id="e-bunch" type="number" min="2" max="500" placeholder="e.g. 6" value={bunchIn} onChange={(e) => setBunchIn(e.target.value)} />
                <div className="hint">{bunchSize >= 2
                  ? `Opening stock is packed in bunches of ${bunchSize}: ${bunches} bunch${bunches === 1 ? '' : 'es'} (one barcode each) and ${singles} single piece${singles === 1 ? '' : 's'}. Scanning a bunch in Billing adds all ${bunchSize} pieces.`
                  : 'Leave empty to keep every piece single. With a number, each full bunch gets ONE barcode sticker and Billing adds the whole bunch when it is scanned.'}</div>
              </div>
            </>
          ) : <div className="hint">Enter sizes and colours to see the grid.</div>}
          <PhotosPanel bare kind={cat?.icon} rows={photoRows} editable
            onAdd={(colour) => void run(() => pickPhoto()).then((p) => p && setPhotos((x) => ({ ...x, [colour]: p })))}
            onRemove={(colour) => setPhotos((x) => { const { [colour]: _gone, ...rest } = x; return rest })} />
        </div>
        <div className="mfoot">
          <button className="btn" onClick={() => onDone()}>{backLabel}</button>
          <button className="btn" disabled={busy} onClick={() => void save(false)}>Save</button>
          <button className="btn p" disabled={busy} onClick={() => void save(true)}>Save & print stickers</button>
        </div>
      </Modal>
      {saved && <SavedPopup text="Product saved" onClose={() => onDone(saved.notice, saved.stickers)} />}
      {palette && <ColourPalette onClose={() => setPalette(false)} onAdd={(name, hex) => void run(() => window.api.catalogue.saveColourShade(name, hex)).then((s) => {
        setPalette(false)
        if (!s) return
        takeShades(s)
        const options = withUsed(COLOUR_CHOICES, used.colours)
        const spelled = options.find((o) => o.toLowerCase() === name.toLowerCase()) ?? name
        if (!colours.some((c) => c.toLowerCase() === name.toLowerCase())) setF((x) => ({ ...x, colours: [...split(x.colours), spelled].join(', ') }))
      })} />}
      {supDlg && <SupplierModal onClose={() => setSupDlg(false)} onSaved={async (s) => { setSupDlg(false); await loadSuppliers(); setSupplierId(s.id) }} />}
      {addCat && <QuickAddCategory onClose={() => setAddCat(false)} onAdded={(c) => { setCats((x) => [...x, c]); setF((x) => ({ ...x, categoryId: c.id })); setAddCat(false) }} />}
    </>
  )
}

/** Edit product → Add colour or size: type what to add, and the pieces received for each new item (all optional). */
function AddPartsModal({ p, onClose, onSaved }: { p: ProductDetail; onClose: () => void; onSaved: (text: string) => void }) {
  const [cols, setCols] = useState<string[]>([])
  const [sizes, setSizes] = useState<string[]>([])
  const [qty, setQty] = useState<Record<string, string>>({})
  const [palette, setPalette] = useState(false)
  const { run, node } = useMsg()
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
  const haveC = [...new Set(p.variants.map((v) => v.colour))], haveS = [...new Set(p.variants.map((v) => v.size))]
  // nothing is added by default: an item is made only for a colour AND a size the user has chosen
  const fresh: [string, string][] = []
  for (const c of cols) for (const s of sizes) if (!p.variants.some((v) => same(v.colour, c) && same(v.size, s))) fresh.push([c, s])
  const save = async () => {
    const r = await run(() => window.api.catalogue.addVariants(p.id, { colours: cols, sizes, pairs: fresh, opening: Object.fromEntries(Object.entries(qty).map(([k, v]) => [k, Number(v) || 0])) }))
    if (r) onSaved(`${r.variantIds.length} new ${r.variantIds.length === 1 ? 'item' : 'items'} added.`)
  }
  return (
    <Modal title="Add a colour or size" wide onClose={onClose}>
      {node}
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <ChipSelect id="ap-cols" label="New colours" placeholder="Choose or type a colour" value={cols} options={withUsed(COLOUR_CHOICES, haveC)} dot={colourOf} show={colourLabel}
          action={<button type="button" className="btn sm" onClick={() => setPalette(true)}>🎨 Palette</button>} onChange={setCols} />
        <ChipSelect id="ap-sizes" label="New sizes" placeholder="Choose or type a size" value={sizes} options={[...new Set([...haveS, ...SIZE_CHOICES])]} onChange={setSizes} />
      </div>
      {fresh.length ? (
        <>
          <div className="hint" style={{ margin: '8px 0 4px' }}>Pieces you have now of each new item (leave empty if none yet). The price is copied from this product’s items of the same colour.</div>
          <div className="tw" style={{ maxHeight: 260, overflow: 'auto' }}>
            <table className="grid-inp">
              <thead><tr><th>Colour</th><th>Size</th><th>Pieces</th></tr></thead>
              <tbody>{fresh.map(([c, s]) => (
                <tr key={`${c}|${s}`}><td><b>{colourLabel(c)}</b></td><td>{s}</td>
                  <td><input type="number" min="0" placeholder="Qty" aria-label={`${c} ${s}: pieces received`} value={qty[`${c}|${s}`] ?? ''} onChange={(e) => setQty({ ...qty, [`${c}|${s}`]: e.target.value })} /></td></tr>
              ))}</tbody>
            </table>
          </div>
        </>
      ) : <div className="hint" style={{ marginTop: 8 }}>Choose the colour and the size to add (to add a new colour in an existing size, pick that size too). Only the items you choose are added.</div>}
      <div className="mfoot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn p" disabled={!fresh.length} onClick={() => void save()}>Add {fresh.length || ''} {fresh.length === 1 ? 'item' : 'items'}</button>
      </div>
      {palette && <ColourPalette onClose={() => setPalette(false)} onAdd={(name, hex) => void run(() => window.api.catalogue.saveColourShade(name, hex)).then((s) => {
        setPalette(false)
        if (!s) return
        setShades(s)
        if (!cols.some((c) => same(c, name))) setCols([...cols, name])
      })} />}
    </Modal>
  )
}

/** Edit product → ✎ beside a colour or size: one new name for every item of it. */
function RenameModal({ productId, kind, from, onClose, onSaved }: { productId: string; kind: 'colour' | 'size'; from: string; onClose: () => void; onSaved: (text: string) => void }) {
  const [to, setTo] = useState(from)
  const { run, node } = useMsg()
  const save = async () => { if (await run(async () => { await window.api.catalogue.renamePart(productId, kind, from, to); return true })) onSaved(`${kind === 'colour' ? 'Colour' : 'Size'} renamed to ${to.trim()}.`) }
  return (
    <Modal title={`Rename the ${kind}`} onClose={onClose}>
      {node}
      <div className="f"><label htmlFor="rn-to">{kind === 'colour' ? 'Colour' : 'Size'} name</label><input id="rn-to" autoFocus maxLength={30} value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void save() }} /></div>
      <div className="hint">Every item of “{from}” on this product gets the new name{kind === 'colour' ? ', and the colour keeps its photo' : ''}. Bills already made keep the old name.</div>
      <div className="mfoot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn p" disabled={!to.trim() || to.trim() === from} onClick={() => void save()}>Rename</button>
      </div>
    </Modal>
  )
}

/** Edit product → ✕ beside a colour or size: removes every item of it (deleted for good, or hidden when bills or stock records exist). */
function RemovePartModal({ variantId, label, onClose, onDone }: { variantId: string; label: string; onClose: () => void; onDone: (text: string) => void }) {
  const { run, node } = useMsg()
  const go = async () => {
    const r = await run(() => window.api.catalogue.removeItem(variantId))
    if (r) onDone(r.how === 'deleted' ? `${label} removed from this product.` : `${label} removed from this product. It is kept in old bills and reports. Add it again to bring it back.`)
  }
  return (
    <Modal title={`Remove ${label}?`} onClose={onClose}>
      {node}
      <p style={{ margin: 0 }}>This item is removed from billing, stock and the product list. Bills already made, reports and stock history stay as they are. It must have no pieces in stock.</p>
      <div className="mfoot">
        <button className="btn" onClick={onClose}>Keep</button>
        <button className="btn danger" onClick={() => void go()}>Remove</button>
      </div>
    </Modal>
  )
}

export function EditProduct({ id, canEdit, onDone }: { id: string; canEdit: boolean; onDone: (notice?: string, stickers?: string[]) => void }) {
  const [p, setP] = useState<ProductDetail | null>(null)
  const [cats, setCats] = useState<CategoryDto[]>([])
  const [head, setHead] = useState({ name: '', internalName: '', brand: '', categoryId: '' })
  const [prices, setPrices] = useState<Record<string, { mrp: string; sale: string }>>({})
  const [photoByColour, setPhotoByColour] = useState<Record<string, ProductPhotoDto>>({})
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [bought, setBought] = useState<ProductPurchaseRow[]>([]) // read-only: where this product was bought (each stock-in has its own supplier)
  const topRef = useRef<HTMLDivElement>(null)
  const [suppliers, setSuppliers] = useState<SupplierDto[]>([])
  useEffect(() => { void window.api.stock.suppliers().then(setSuppliers).catch(() => undefined) }, [])
  const [saved, setSaved] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [addCat, setAddCat] = useState(false)
  const [costs, setCosts] = useState<Record<string, string>>({})
  /** typed GST and discount; null = still what the product has */
  const [gstEdit, setGstEdit] = useState<{ on: boolean; val: string } | null>(null)
  const [discEdit, setDiscEdit] = useState<{ kind: DiscountKind; val: string } | null>(null)
  const [renaming, setRenaming] = useState<{ kind: 'colour' | 'size'; from: string } | null>(null)
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null)
  const { run, attempt, setMsg, node } = useMsg()

  const load = useCallback(async () => {
    // Reload quietly: this must never clear a "Saved" message that the caller has just shown.
    let d: ProductDetail
    try { d = await window.api.catalogue.product(id) } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }); return }
    setP(d)
    setHead({ name: d.name, internalName: d.internalName, brand: d.brand, categoryId: d.categoryId })
    setPrices(Object.fromEntries(d.variants.map((v) => [v.id, { mrp: String(v.mrp / 100), sale: String(v.salePrice / 100) }])))
    setCosts(Object.fromEntries(d.variants.map((v) => [v.id, String(v.cost / 100)])))
    setGstEdit(null); setDiscEdit(null)
    const list = await window.api.catalogue.photos(id).catch(() => [] as ProductPhotoDto[])
    setPhotoByColour(Object.fromEntries(list.map((p) => [p.colour, p])))
    setBought(await window.api.stock.productPurchases(id).catch(() => [] as ProductPurchaseRow[]))
  }, [id, setMsg])

  useEffect(() => { void load(); void run(() => window.api.catalogue.categories()).then((c) => c && setCats(c)) }, [load, run])

  if (!p) return <>{node}</>

  const cat = cats.find((c) => c.id === head.categoryId)
  const gstNow = gstEdit ?? (p.gstRate === null ? { on: cat?.mode !== 'exempt', val: cat?.mode === 'fixed' ? String(cat.rate) : '' } : p.gstRate === 0 && cat?.mode !== 'fixed' ? { on: false, val: '' } : { on: true, val: String(p.gstRate) })
  const discNow = discEdit ?? { kind: (p.discount?.kind ?? 'percent') as DiscountKind, val: p.discount ? String(p.discount.value) : '' }
  const uniform = (pick: (id: string) => string): string => { const all = new Set(p.variants.map((v) => pick(v.id))); return all.size === 1 ? [...all][0]! : '' }
  const allMrp = uniform((i) => prices[i]?.mrp ?? ''), allSale = uniform((i) => prices[i]?.sale ?? ''), allCost = uniform((i) => costs[i] ?? '')
  const setAll = (patch: Partial<{ mrp: string; sale: string }>) => setPrices(Object.fromEntries(p.variants.map((v) => [v.id, { ...prices[v.id]!, ...patch }])))
  const discSale = (mrp: string, kind: DiscountKind, val: string): string | null => { const r = discountedPrice(toPaise(mrp), kind, val); return r === null ? null : String(r / 100) }
  const gstShown = cat ? gstRate('regular', cat, toPaise(allSale || allMrp)) : 0
  // Colours of this product, in order, each with its photo if it has one. Photo changes are saved at once.
  const photoRows: ColourPhoto[] = [...new Set(p.variants.map((v) => v.colour))].map((c) => ({ colour: c, dataUrl: photoByColour[c]?.dataUrl ?? null, fileName: photoByColour[c] ? 'Photo added' : null })) // the stored file name is an internal id: not shown

  async function addPhoto(colour: string) {
    const c = await run(() => pickPhoto())
    if (!c) return
    if (await attempt(() => window.api.catalogue.setColourPhoto(id, colour, c.file))) { setMsg({ ok: true, text: `${colour} photo saved.` }); await load() }
  }

  async function removePhoto(colour: string) {
    if (await attempt(() => window.api.catalogue.removePhoto(id, colour))) { setMsg({ ok: true, text: `${colour} photo removed.` }); await load() }
  }

  async function archive() {
    const done = await attempt(() => window.api.catalogue.archive(id))
    setConfirmArchive(false) // close the dialog whether it worked or not; a failure shows its message on the screen
    if (done) onDone('Product archived. Find it under Products → Show archived.')
  }

  async function remove() {
    const done = await attempt(() => window.api.catalogue.deleteProduct(id))
    setConfirmDelete(false) // a refusal (the product has bills or stock records) shows its message on the screen
    if (done) onDone('Product deleted.')
  }

  async function restore() {
    if (await attempt(() => window.api.catalogue.restore(id))) onDone('Product restored. It is back in the product list.')
  }

  async function saveChanges() {
    if (!p) return
    const ok = await run(async () => {
      for (const v of p.variants) {
        const pr = prices[v.id]
        if (pr && (toPaise(pr.mrp) !== v.mrp || toPaise(pr.sale) !== v.salePrice || toPaise(costs[v.id] ?? '') !== v.cost)) await window.api.catalogue.prices(v.id, toPaise(pr.mrp), toPaise(pr.sale), toPaise(costs[v.id] ?? ''))
      }
      // the GST rate to keep on the product: only when it differs from what the category already gives (as in Add product)
      const typed = Number(gstNow.val)
      const gstOut = !gstNow.on ? (cat?.mode === 'exempt' ? null : 0) : gstNow.val.trim() === '' ? null : cat?.mode === 'fixed' && typed === cat.rate ? null : typed
      await window.api.catalogue.update(id, { ...head, gstRate: gstOut, discount: discNow.val ? { kind: discNow.kind, value: Number(discNow.val) } : null })
      return true
    })
    if (ok) return setSaved(true) // the popup shows, then we go back
    topRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) // the error is at the top; the buttons are at the bottom
  }

  return (
    <>
      <div className="head">
        <h1>Edit product</h1>
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => onDone()}>Back to products</button>
      </div>
      {saved && <SavedPopup text="Product saved" onClose={() => onDone()} />}
      {addOpen && <AddPartsModal p={p} onClose={() => setAddOpen(false)} onSaved={(text) => { setAddOpen(false); setMsg({ ok: true, text }); void load() }} />}
      {renaming && <RenameModal productId={id} kind={renaming.kind} from={renaming.from} onClose={() => setRenaming(null)} onSaved={(text) => { setRenaming(null); setMsg({ ok: true, text }); void load() }} />}
      {removing && <RemovePartModal variantId={removing.id} label={removing.label} onClose={() => setRemoving(null)} onDone={(text) => { setRemoving(null); setMsg({ ok: true, text }); void load() }} />}
      {addCat && <QuickAddCategory onClose={() => setAddCat(false)} onAdded={(c) => { setCats((x) => [...x, c]); setHead((x) => ({ ...x, categoryId: c.id })); setAddCat(false) }} />}
      <div ref={topRef}>{node}</div>
      {!p.active && <div className="banner">This product is archived: it is hidden from the product list, billing and stock. Click Restore to bring it back.</div>}
      {confirmArchive && (
        <Modal title="Archive this product?" onClose={() => setConfirmArchive(false)}>
          <p style={{ margin: 0 }}>{p.name} will disappear from the product list, billing and stock. Its stock and old bills are kept, and you can restore it later from Products → Show archived.</p>
          <div className="mfoot">
            <button className="btn" onClick={() => setConfirmArchive(false)}>Keep</button>
            <button className="btn danger" onClick={() => void archive()}>Archive</button>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title="Delete this product?" onClose={() => setConfirmDelete(false)}>
          <p style={{ margin: 0 }}>{p.name} will be deleted for good, with its stock and photos. This works only for a product with no bills or stock records. If it has any, archive it instead.</p>
          <div className="mfoot">
            <button className="btn" onClick={() => setConfirmDelete(false)}>Keep</button>
            <button className="btn danger" onClick={() => void remove()}>Delete</button>
          </div>
        </Modal>
      )}
      <div className="cols">
        <div className="panel">
          <div className="row">
            <div className="f"><label htmlFor="h-name">Product name</label><input id="h-name" disabled={!canEdit} value={head.name} onChange={(e) => setHead({ ...head, name: e.target.value })} /></div>
            <div className="f"><label htmlFor="h-brand">Brand</label><input id="h-brand" disabled={!canEdit} value={head.brand} onChange={(e) => setHead({ ...head, brand: e.target.value })} /></div>
          </div>
          <div className="f"><label htmlFor="h-int">Internal name (optional)</label><input id="h-int" maxLength={60} disabled={!canEdit} placeholder="Your own name or code, only your team sees it" value={head.internalName} onChange={(e) => setHead({ ...head, internalName: e.target.value })} /></div>
          <div className="row">
            <div className="f"><label htmlFor="h-cat">Category</label>
              <select id="h-cat" disabled={!canEdit} value={head.categoryId} onChange={(e) => (e.target.value === '__new__' ? setAddCat(true) : setHead({ ...head, categoryId: e.target.value }))}>
                {cats.map((c) => <option key={c.id} value={c.id}>{c.name} (HSN {c.hsn})</option>)}
                <option value="__new__">+ Add new category…</option>
              </select>
            </div>
          </div>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="f">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label htmlFor="h-gst">GST %</label>
                <label htmlFor="h-gst-on" style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 500 }}>
                  <input id="h-gst-on" type="checkbox" disabled={!canEdit} checked={gstNow.on} onChange={(e) => setGstEdit({ ...gstNow, on: e.target.checked })} style={{ width: 'auto' }} /> GST applies
                </label>
              </div>
              <input id="h-gst" type="number" min="0" max="28" step="1" disabled={!canEdit || !gstNow.on} value={gstNow.on ? gstNow.val : '0'} onChange={(e) => setGstEdit({ ...gstNow, val: e.target.value })}
                placeholder={cat?.mode === 'auto' ? `Auto: ${gstShown}% at this price` : cat?.mode === 'exempt' ? 'Exempt (0%)' : ''} />
              <div className="hint">{!gstNow.on ? 'No GST on this product: bills show it at 0%.' : cat?.mode === 'auto' ? 'Leave empty to follow the category: 5% up to ₹2,500 per piece, else 18%.' : 'Taken from the category. Change it only for this product.'}</div>
            </div>
          </div>
          {canEdit && <>
            <div className="hint" style={{ marginBottom: 4 }}>Prices for <b>all items</b> at once. You can still change one item in the table below.</div>
            <div className="row">
              <div className="f"><label htmlFor="h-mrp">MRP ₹</label><input id="h-mrp" type="number" min="0" placeholder={allMrp ? '' : 'Different'} value={allMrp} onChange={(e) => { const v = e.target.value; setAll({ mrp: v, ...(discNow.val ? { sale: discSale(v, discNow.kind, discNow.val) ?? '' } : {}) }) }} /></div>
              <div className="f">
                <label htmlFor="h-disc">Discount (optional)</label>
                <div className="discf">
                  <select aria-label="Discount type" value={discNow.kind} onChange={(e) => setDiscEdit({ kind: e.target.value as DiscountKind, val: '' })}>
                    <option value="percent">%</option>
                    <option value="flat">Flat ₹</option>
                  </select>
                  <input id="h-disc" inputMode="decimal" placeholder={discNow.kind === 'percent' ? 'e.g. 10' : 'e.g. 100'} value={discNow.val}
                    onChange={(e) => { const v = cleanAmountInput(e.target.value); setDiscEdit({ kind: discNow.kind, val: v }); if (v && allMrp) { const sale = discSale(allMrp, discNow.kind, v); if (sale !== null) setAll({ sale }) } }} />
                </div>
              </div>
              <div className="f"><label htmlFor="h-sale">Sale price ₹</label><input id="h-sale" type="number" min="0" placeholder={allSale ? '' : 'Different'} value={allSale} onChange={(e) => { setDiscEdit({ kind: discNow.kind, val: '' }); setAll({ sale: e.target.value }) }} /></div>
              <div className="f"><label htmlFor="h-cost">Cost ₹</label><input id="h-cost" type="number" min="0" placeholder={allCost ? '' : 'Different'} value={allCost} onChange={(e) => setCosts(Object.fromEntries(p.variants.map((v) => [v.id, e.target.value])))} /></div>
            </div>
          </>}
          <div className="hint" style={{ marginBottom: 8 }}>Every piece has its own serial number. Stickers carry the barcode and the serial, and Billing scans each piece.</div>
          <div className="tw">
            <table>
              <thead><tr><th>Colour</th><th>Size</th><th>Barcode</th><th className="r">Stock</th><th>MRP ₹</th><th>Sale ₹</th>{canEdit && <th>Cost ₹</th>}{canEdit && <th></th>}</tr></thead>
              <tbody>
                {p.variants.map((v, i) => (
                  <tr key={v.id}>
                    <td>{colourLabel(v.colour)}{canEdit && p.variants.findIndex((x) => x.colour === v.colour) === i && <span className="partbtns"><button type="button" className="btn sm" title="Rename this colour" aria-label={`Rename colour ${v.colour}`} onClick={() => setRenaming({ kind: 'colour', from: v.colour })}>✎</button></span>}</td>
                    <td>{v.size}{canEdit && p.variants.findIndex((x) => x.size === v.size) === i && <span className="partbtns"><button type="button" className="btn sm" title="Rename this size" aria-label={`Rename size ${v.size}`} onClick={() => setRenaming({ kind: 'size', from: v.size })}>✎</button></span>}</td><td className="mono">{v.barcode}</td>
                    <td className="r num">{v.stock}</td>
                    <td><input type="number" style={{ width: 110 }} aria-label="MRP" disabled={!canEdit} value={prices[v.id]?.mrp ?? ''} onChange={(e) => setPrices({ ...prices, [v.id]: { ...prices[v.id]!, mrp: e.target.value } })} /></td>
                    <td><input type="number" style={{ width: 110 }} aria-label="Sale price" disabled={!canEdit} value={prices[v.id]?.sale ?? ''} onChange={(e) => setPrices({ ...prices, [v.id]: { ...prices[v.id]!, sale: e.target.value } })} /></td>
                    {canEdit && <td><input type="number" style={{ width: 110 }} aria-label="Cost" min="0" value={costs[v.id] ?? ''} onChange={(e) => setCosts({ ...costs, [v.id]: e.target.value })} /></td>}
                    {canEdit && <td><button type="button" className="btn sm danger" title="Remove this item" aria-label={`Remove ${v.colour} ${v.size}`} onClick={() => setRemoving({ id: v.id, label: `${colourLabel(v.colour)} ${v.size}` })}>Remove</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canEdit && <div style={{ marginTop: 8 }}><button type="button" className="btn" onClick={() => setAddOpen(true)}>+ Add colour or size</button></div>}
          {/* only for a product that was bought through a stock-in; otherwise the section is not shown at all */}
          {bought.length > 0 && <div style={{ marginTop: 14 }} aria-label="Bought from">
            <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>Bought from</h3>
            {[...new Set(bought.map((b) => b.supplierId))].flatMap((sid) => suppliers.filter((s) => s.id === sid)).map((s) => <SupplierDetails key={s.id} s={s} />)}
                <>
                  <div className="sub" style={{ marginBottom: 6 }}>Last supplier: <b>{bought[0]!.supplier ?? 'No supplier'}</b> · {fmtDay(bought[0]!.at)}</div>
                  <div className="tw" style={{ maxHeight: 220, overflow: 'auto' }}>
                    <table>
                      <thead><tr><th>Date</th><th>Supplier</th><th>Bill no</th><th>Colour · size</th><th className="r">Pieces</th>{bought[0]!.cost !== null && <th className="r">Cost ₹</th>}</tr></thead>
                      <tbody>
                        {bought.map((b, i) => (
                          <tr key={i}>
                            <td>{fmtDay(b.at)}</td><td>{b.supplier ?? <span className="muted">No supplier</span>}</td><td>{b.billNo ?? '—'}{b.hasBill && <> <button type="button" className="btn sm" onClick={() => void window.api.stock.openBill(b.purchaseId).catch((e) => window.alert(e instanceof Error ? e.message : 'The bill could not be opened.'))}>View</button></>}</td>
                            <td>{b.colour} · {b.size}</td><td className="r num">{b.qty}</td>
                            {b.cost !== null && <td className="r num">{formatRupees(b.cost)}</td>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
          </div>}
        </div>
        {canEdit ? (
          <PhotosPanel kind={cats.find((c) => c.id === head.categoryId)?.icon} rows={photoRows} editable onAdd={(c) => void addPhoto(c)} onRemove={(c) => void removePhoto(c)}>
            <button className="btn p" onClick={() => void saveChanges()}>Save changes</button>
            <button className="btn" onClick={() => onDone(undefined, p.variants.map((v) => v.id))}>Reprint stickers</button>
            {p.active
              ? <button className="btn danger" onClick={() => setConfirmArchive(true)}>Archive</button>
              : <button className="btn p" onClick={() => void restore()}>Restore</button>}
            <button className="btn danger" onClick={() => setConfirmDelete(true)}>Delete</button>
          </PhotosPanel>
        ) : (
          <PhotosPanel kind={cats.find((c) => c.id === head.categoryId)?.icon} rows={photoRows} editable={false} onAdd={() => undefined} onRemove={() => undefined} />
        )}
      </div>
    </>
  )
}

