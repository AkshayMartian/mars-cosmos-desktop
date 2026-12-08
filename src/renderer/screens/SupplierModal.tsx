import { useState } from 'react'
import type { SupplierDto } from '@shared/catalogue'
import { cleanMobile } from '@shared/mobile'
import { MobileHint, Modal, useMsg } from '../ui'

/** Add a supplier, or change one when `editing` is given. */
export function SupplierModal({ editing, onClose, onSaved }: { editing?: SupplierDto; onClose: () => void; onSaved: (s: SupplierDto) => void }) {
  const [f, setF] = useState({ name: editing?.name ?? '', mobile: editing?.mobile ?? '', gstin: editing?.gstin ?? '', address: editing?.address ?? '' })
  const { run, node } = useMsg()
  const save = async () => { const s = await run(() => (editing ? window.api.stock.updateSupplier(editing.id, f) : window.api.stock.addSupplier(f))); if (s) onSaved(s) }
  return (
    <Modal title={editing ? 'Edit supplier' : 'Add supplier'} onClose={onClose}>
      {node}
      <div className="f"><label htmlFor="su-n">Name</label><input id="su-n" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void save()} /></div>
      <div className="row">
        <div className="f"><label htmlFor="su-m">Mobile</label><input id="su-m" inputMode="numeric" maxLength={10} placeholder="10 digits (optional)" value={f.mobile} onChange={(e) => setF({ ...f, mobile: cleanMobile(e.target.value) })} /><MobileHint value={f.mobile} /></div>
        <div className="f"><label htmlFor="su-g">GSTIN</label><input id="su-g" maxLength={15} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} /></div>
      </div>
      <div className="f"><label htmlFor="su-a">Address</label><textarea id="su-a" rows={3} maxLength={250} placeholder="Shop no, street, city, pincode (optional)" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
      <div className="mfoot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn p" onClick={() => void save()}>Save</button></div>
    </Modal>
  )
}
