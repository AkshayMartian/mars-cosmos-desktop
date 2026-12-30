import { useEffect, useState } from 'react'
import type { CategoryDto } from '@shared/catalogue'
import { GARMENTS, garmentFor } from '@shared/garments'
import { hsnFor } from '@shared/hsn'
import { Garment } from '../components/Garment'
import { Modal, useMsg } from '../ui'

const gstText = (c: CategoryDto): string =>
  c.mode === 'auto' ? 'Clothing auto (5% / 18%)' : c.mode === 'fixed' ? `${c.rate}% fixed` : 'Exempt'

/** A small "Add category" dialog, for use from wherever a category is picked (Add product, Edit product), so a missing one can be added on the spot. */
export function QuickAddCategory({ onClose, onAdded }: { onClose: () => void; onAdded: (c: CategoryDto) => void }) {
  const [name, setName] = useState('')
  const [hsn, setHsn] = useState('')
  const shownHsn = hsn || hsnFor(name)
  const [gst, setGst] = useState('auto')
  const [icon, setIcon] = useState('')
  const shownIcon = icon || garmentFor(name)
  const { run, node } = useMsg()

  async function add() {
    if (!name.trim()) return
    const c = await run(() => window.api.catalogue.addCategory({ name, hsn: shownHsn, gst: gst === 'auto' ? 'auto' : (Number(gst) as 5 | 12 | 18), icon: shownIcon }), 'Category added')
    if (c) onAdded(c)
  }

  return (
    <Modal title="Add category" onClose={onClose}>
      {node}
      <div className="f"><label htmlFor="qc-n">Name</label><input id="qc-n" autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} /></div>
      <div className="row">
        <div className="f"><label htmlFor="qc-h">HSN</label><input id="qc-h" value={shownHsn} placeholder="Fills in from the name" onChange={(e) => setHsn(e.target.value)} /></div>
        <div className="f"><label htmlFor="qc-g">GST</label>
          <select id="qc-g" value={gst} onChange={(e) => setGst(e.target.value)}>
            <option value="auto">Clothing auto</option><option value="5">5% fixed</option><option value="12">12% fixed</option><option value="18">18% fixed</option>
          </select>
        </div>
      </div>
      {name.trim() && <div className="hint">{hsnFor(name) ? (hsn && hsn !== hsnFor(name) ? `Suggested HSN for "${name.trim()}": ${hsnFor(name)}` : `HSN ${hsnFor(name)} suggested from the name. You can change it.`) : 'No HSN suggestion for this name. Type the code.'}</div>}
      <div className="f">
        <label>Picture <span className="muted">· shown when an item has no photo</span></label>
        <div className="tt" role="group" aria-label="Picture">
          {GARMENTS.map((g) => (
            <button key={g.key} type="button" aria-pressed={shownIcon === g.key} onClick={() => setIcon(g.key)}>
              <span><Garment kind={g.key} size={34} /></span>{g.label}
            </button>
          ))}
        </div>
      </div>
      <div className="mfoot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn p" disabled={!name.trim()} onClick={() => void add()}>Add</button></div>
    </Modal>
  )
}

/** The category list + add form; used in the Categories window and in the first-run wizard. */
export function CategoriesPanel() {
  const [cats, setCats] = useState<CategoryDto[]>([])
  const [name, setName] = useState('')
  /** '' = not typed yet, so it follows the name as a guess (see hsnFor) */
  const [hsn, setHsn] = useState('')
  const shownHsn = hsn || hsnFor(name)
  const [gst, setGst] = useState('auto')
  /** the picture for items without a photo; '' = not chosen yet, so it follows the name */
  const [icon, setIcon] = useState('')
  const shownIcon = icon || garmentFor(name)
  /** the category whose picture is being changed (its tile row is open under it) */
  const [editing, setEditing] = useState<string | null>(null)
  const { run, attempt, node } = useMsg()

  const load = () => run(() => window.api.catalogue.categories()).then((c) => c && setCats(c))
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function remove(c: CategoryDto) {
    if (!window.confirm(`Delete the category "${c.name}"? This cannot be undone.`)) return
    if (await attempt(() => window.api.catalogue.deleteCategory(c.id), `${c.name} deleted`)) { setEditing(null); await load() }
  }

  async function add() {
    const c = await run(() => window.api.catalogue.addCategory({ name, hsn: shownHsn, gst: gst === 'auto' ? 'auto' : (Number(gst) as 5 | 12 | 18), icon: shownIcon }), 'Category added')
    if (c) { setName(''); setHsn(''); setGst('auto'); setIcon(''); await load() }
  }

  return (
    <>
      {node}
      <div className="tw scroll">
        <table>
          <thead><tr><th>Name</th><th>Picture</th><th>HSN</th><th>GST</th><th /></tr></thead>
          <tbody>{cats.map((c) => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <td>
                <button type="button" className="btn sm" aria-expanded={editing === c.id} title="Change the picture" aria-label={`Change the picture for ${c.name}`} onClick={() => setEditing(editing === c.id ? null : c.id)}>
                  <Garment kind={c.icon} size={26} />{GARMENTS.find((g) => g.key === c.icon)?.label ?? 'Other'} ✎
                </button>
              </td>
              <td className="mono">{c.hsn}</td><td>{gstText(c)}</td>
              <td className="r"><button type="button" className="btn sm danger" aria-label={`Delete ${c.name}`} onClick={() => void remove(c)}>Delete</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {editing && cats.find((c) => c.id === editing) && (
        <div className="f catpick">
          <label>Picture for {cats.find((c) => c.id === editing)!.name}</label>
          <div className="tt" role="group" aria-label={`Type of item for ${cats.find((c) => c.id === editing)!.name}`}>
            {GARMENTS.map((g) => (
              <button key={g.key} type="button" aria-pressed={cats.find((c) => c.id === editing)!.icon === g.key}
                onClick={() => void run(() => window.api.catalogue.setCategoryIcon(editing, g.key), 'Picture changed').then(() => { setEditing(null); return load() })}>
                <span><Garment kind={g.key} size={34} /></span>{g.label}
              </button>
            ))}
          </div>
          <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => setEditing(null)}>Done</button>
        </div>
      )}
      <div className="row">
        <div className="f"><label htmlFor="ct-n">New category</label><input id="ct-n" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} /></div>
        <div className="f"><label htmlFor="ct-h">HSN</label><input id="ct-h" value={shownHsn} onChange={(e) => setHsn(e.target.value)} /></div>
        <div className="f"><label htmlFor="ct-g">GST</label>
          <select id="ct-g" value={gst} onChange={(e) => setGst(e.target.value)}>
            <option value="auto">Clothing auto</option><option value="5">5% fixed</option><option value="12">12% fixed</option><option value="18">18% fixed</option>
          </select>
        </div>
        <button className="btn" onClick={() => void add()}>Add</button>
      </div>
      <div className="f">
        <label>Type of item <span className="muted">· the picture shown when a product has no photo</span></label>
        <div className="tt" role="group" aria-label="Type of item">
          {GARMENTS.map((g) => (
            <button key={g.key} type="button" aria-pressed={shownIcon === g.key} onClick={() => setIcon(g.key)}>
              <span><Garment kind={g.key} size={34} /></span>{g.label}
            </button>
          ))}
        </div>
      </div>
      <div className="hint">Ask your CA to confirm the HSN code and GST rate before you start selling.</div>
    </>
  )
}

export function CategoriesModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Categories" onClose={onClose}>
      <CategoriesPanel />
      <div className="mfoot"><button className="btn p" onClick={onClose}>Done</button></div>
    </Modal>
  )
}
