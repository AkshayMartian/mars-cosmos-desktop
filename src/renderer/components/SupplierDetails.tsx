import type { SupplierDto } from '@shared/catalogue'

/** The saved details of one supplier: name, then mobile, GSTIN and address (only what was entered). */
export function SupplierDetails({ s }: { s: SupplierDto }) {
  const rows = ([['Mobile', s.mobile], ['GSTIN', s.gstin], ['Address', s.address]] as const).filter(([, v]) => v)
  return (
    <div className="supinfo">
      <b>{s.name}</b>
      {rows.length
        ? <dl>{rows.map(([label, v]) => <div key={label}><dt>{label}</dt><dd>{v}</dd></div>)}</dl>
        : <div className="sub">No mobile, GSTIN or address saved for this supplier.</div>}
    </div>
  )
}
