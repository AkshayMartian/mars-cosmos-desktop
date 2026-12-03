import { useState } from 'react'
import type { SupplierDto } from '@shared/catalogue'
import { cleanMobile } from '@shared/mobile'
import { MobileHint, Modal, useMsg } from '../ui'

export function SupplierModal({ onClose, onSaved }: { onClose: () => void; onSaved: (s: SupplierDto) => void }) {
  const [f, setF] = useState({ name: '', mobile: '', gstin: '' })
  const { run, node } = useMsg()
  const save = async () => { const s = await run(() => window.api.stock.addSupplier(f)); if (s) onSaved(s) }
  return (
    <Modal title="Add supplier" onClose={onClose}>
      {node}
      <div className="f"><label htmlFor="su-n">Name</label><input id="su-n" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void save()} /></div>
      <div className="row">
        <div className="f"><label htmlFor="su-m">Mobile</label><input id="su-m" inputMode="numeric" maxLength={10} placeholder="10 digits (optional)" value={f.mobile} onChange={(e) => setF({ ...f, mobile: cleanMobile(e.target.value) })} /><MobileHint value={f.mobile} /></div>
        <div className="f"><label htmlFor="su-g">GSTIN</label><input id="su-g" maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></div>
      </div>
      <div className="mfoot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn p" onClick={() => void save()}>Save</button></div>
    </Modal>
  )
}
