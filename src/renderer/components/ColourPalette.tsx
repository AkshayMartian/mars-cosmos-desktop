import { useState } from 'react'
import { Modal } from '../ui'

/** Shades often seen in clothing, each with the name a shop would call it. */
const PALETTE: [string, string][] = [
  ['Red', '#C62828'], ['Crimson', '#A4133C'], ['Maroon', '#7B1E3A'], ['Wine', '#5E2230'], ['Coral', '#F1735F'], ['Peach', '#F4B393'], ['Baby pink', '#F6C6D0'], ['Pink', '#E8739E'],
  ['Rani pink', '#D6246E'], ['Magenta', '#B5179E'], ['Orange', '#F07D22'], ['Rust', '#B24A22'], ['Mustard', '#C99A1E'], ['Yellow', '#F2C529'], ['Lemon', '#F7E463'], ['Gold', '#C9A227'],
  ['Mint', '#A8DCC1'], ['Pista', '#BFD59A'], ['Parrot green', '#5DBB46'], ['Green', '#2E7D4F'], ['Bottle green', '#12503F'], ['Olive', '#7C7F35'], ['Sea green', '#2E9E8F'], ['Teal', '#11737A'],
  ['Firozi', '#19B5C4'], ['Sky', '#93C5EA'], ['Light blue', '#B9D4F0'], ['Blue', '#2F62C4'], ['Royal blue', '#2440A8'], ['Navy', '#1D2A57'], ['Ink blue', '#1F3A5F'], ['Denim', '#4A6C97'],
  ['Lavender', '#BBA6DE'], ['Violet', '#8352D9'], ['Purple', '#6D3FA0'], ['Plum', '#6A2C5E'], ['Brown', '#6E4630'], ['Coffee', '#4B3023'], ['Camel', '#B5854F'], ['Tan', '#C99C6B'],
  ['Khaki', '#B8A77C'], ['Beige', '#DCC7A1'], ['Cream', '#F0E6CF'], ['White', '#FFFFFF'], ['Silver', '#C4C8CE'], ['Grey', '#8C9097'], ['Charcoal', '#3A3D43'], ['Black', '#17171C']
]

/** Choose the shade of the cloth (a ready one, or any shade from the colour picker) and what to call it. */
export function ColourPalette({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, hex: string) => void }) {
  const [hex, setHex] = useState('')
  const [name, setName] = useState('')
  /** the shop typed its own name: choosing another shade must not replace it */
  const [own, setOwn] = useState(false)
  const clean = name.replace(/,/g, ' ').trim()
  const add = () => { if (clean && hex) onAdd(clean, hex) }
  return (
    <Modal title="Choose the cloth colour" onClose={onClose}>
      <div className="palette" role="group" aria-label="Ready shades">
        {PALETTE.map(([n, h]) => (
          <button key={n} type="button" title={n} aria-label={n} aria-pressed={h.toLowerCase() === hex.toLowerCase()} style={{ background: h }}
            onClick={() => { setHex(h); if (!own || !clean) { setName(n); setOwn(false) } }} />
        ))}
      </div>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div className="f" style={{ flex: 'none', minWidth: 0 }}>
          <label htmlFor="cp-x">Exact shade</label>
          <input id="cp-x" type="color" className="shade" value={hex || '#2f62c4'} onChange={(e) => setHex(e.target.value)} />
        </div>
        <div className="f"><label htmlFor="cp-n">Colour name</label>
          <input id="cp-n" maxLength={30} placeholder="e.g. Peacock blue" value={name} onChange={(e) => { setName(e.target.value); setOwn(true) }} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} /></div>
      </div>
      <div className="hint">Tap a ready shade, or use Exact shade to match the cloth. Every item with this colour name shows this shade.</div>
      <div className="mfoot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn p" disabled={!clean || !hex} onClick={add}>Add colour</button>
      </div>
    </Modal>
  )
}
