import { useCallback, useEffect, useState } from 'react'
import { Icon } from './Icon'
import { Modal } from '../ui'

interface Low { name: string; size: string; stock: number }

/** The bell in the top bar: items at or below their minimum stock. */
export function AlertsBell({ onItems }: { onItems?: () => void }) {
  const [low, setLow] = useState<Low[]>([])
  const [open, setOpen] = useState(false)
  const load = useCallback(() => {
    void window.api.catalogue.products().then((rows) => {
      const out: Low[] = []
      for (const p of rows) for (const v of p.variants) if (v.stock <= v.minStock) out.push({ name: p.name, size: v.size, stock: v.stock })
      setLow(out)
    }).catch(() => setLow([]))
  }, [])
  useEffect(() => {
    load()
    window.addEventListener('mars:sale-saved', load)
    window.addEventListener('mars:settings-saved', load)
    return () => { window.removeEventListener('mars:sale-saved', load); window.removeEventListener('mars:settings-saved', load) }
  }, [load])
  return (
    <>
      <button className="ib bellb" title="Alerts" aria-label="Alerts" onClick={() => { load(); setOpen(true) }}>
        <Icon name="bell" />{low.length > 0 && <i className="belldot" />}
      </button>
      {open && (
        <Modal title="Alerts" onClose={() => setOpen(false)}>
          {low.length === 0 ? <p className="muted">Nothing needs your attention.</p> : (
            <ul className="alertlist">
              {low.slice(0, 40).map((l, i) => (
                <li key={i}><span>{l.name} <small className="muted">{l.size}</small></span><b className={l.stock <= 0 ? 'bad' : ''}>{l.stock <= 0 ? 'Out of stock' : `${l.stock} left`}</b></li>
              ))}
            </ul>
          )}
          {onItems && low.length > 0 && <button className="btn p" onClick={() => { setOpen(false); onItems() }}>Open Items</button>}
        </Modal>
      )}
    </>
  )
}
