import { useState, type ReactNode } from 'react'

/**
 * Several values as chips, with a dropdown of ready choices. A value that is not in the list can be typed:
 * Enter or a comma adds it (so does leaving the box), Backspace on an empty box takes the last chip off.
 */
export function ChipSelect({ id, label, value, options, onChange, placeholder, dot, show, action }: {
  id: string; label: string; value: string[]; options: string[]; onChange: (v: string[]) => void; placeholder?: string
  /** a CSS colour to show beside a value (for colour names) */
  dot?: (v: string) => string
  /** the text to show on a chip instead of the value itself */
  show?: (v: string) => string
  /** a small button beside the label */
  action?: ReactNode
}) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(-1) // the choice picked with the arrow keys; -1 = what is typed

  const has = (list: string[], v: string) => list.some((x) => x.toLowerCase() === v.toLowerCase())
  const typed = text.trim()
  const left = options.filter((o) => !has(value, o) && o.toLowerCase().includes(typed.toLowerCase()))
  const isNew = typed !== '' && !has(options, typed) && !has(value, typed)
  const rows = isNew ? [...left, typed] : left

  const add = (raw: string) => {
    const next = [...value]
    for (const part of raw.split(',')) {
      const v = part.trim()
      // a ready choice keeps its own spelling: "blue" is "Blue"
      if (v && !has(next, v)) next.push(options.find((o) => o.toLowerCase() === v.toLowerCase()) ?? v)
    }
    if (next.length > value.length) onChange(next)
    setText(''); setAt(-1)
  }
  const remove = (v: string) => onChange(value.filter((x) => x !== v))

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt((i) => Math.min(rows.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(-1, i - 1)) }
    else if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(rows[at] ?? text) }
    else if (e.key === 'Backspace' && !text && value.length) remove(value[value.length - 1]!)
    else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } // closes the list, not the whole form
  }

  return (
    <div className="f chipsel">
      <div className="chiphead"><label htmlFor={id}>{label}</label>{action}</div>
      <div className="chipbox" onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); document.getElementById(id)?.focus(); setOpen(true) } }}>
        {value.map((v) => (
          <span className="chip" key={v}>
            {dot && <i className="dot" style={{ background: dot(v) }} />}{show ? show(v) : v}
            <button type="button" aria-label={`Remove ${v}`} onClick={() => remove(v)}>✕</button>
          </span>
        ))}
        <input id={id} autoComplete="off" role="combobox" aria-expanded={open && rows.length > 0} aria-controls={`${id}-list`} placeholder={value.length ? '' : placeholder}
          value={text} onChange={(e) => { if (e.target.value.includes(',')) add(e.target.value); else { setText(e.target.value); setAt(-1) } setOpen(true) }}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => { add(text); setOpen(false) }} onKeyDown={onKey} />
        <span className="caret" aria-hidden="true">▾</span>
      </div>
      {open && rows.length > 0 && (
        <div className="chiplist" id={`${id}-list`} role="listbox" aria-label={`${label} choices`}>
          {rows.map((o, i) => (
            // mousedown, not click: the box must not lose focus before the choice is taken
            <button type="button" key={o} role="option" aria-selected={i === at} tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); add(o) }}>
              {dot && <i className="dot" style={{ background: dot(o) }} />}{isNew && o === typed ? `Add "${o}"` : o}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
