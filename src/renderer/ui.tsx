import { useCallback, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { isIndianMobile, MOBILE_MSG } from '@shared/mobile'

/** Dialog over the screen (design: blurred backdrop, pop-in card). Esc, the × and a click on the backdrop close it. */
export function Modal({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const self = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const open = document.querySelectorAll('.scrim')
      if (open[open.length - 1] !== self.current) return // a dialog opened over this one takes the key
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  // drawn on the page body: inside the main panel (which has its own glass layer) the blur would only reach that panel, not the side bar and top bar
  return createPortal(
    <div ref={self} className="scrim" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={`modal${wide ? ' wide' : ''}`}>
        <h2>{title}<button type="button" className="x" aria-label="Close" onClick={onClose}>×</button></h2>
        {children}
      </div>
    </div>,
    document.body
  )
}

/** Shared bits for screens. `useMsg` shows one success/error line; `run` wraps an IPC call and reports failures. */
/**
 * A barcode scanner is just a keyboard: it types the digits and presses Enter into whatever has focus. If the scan box
 * lost focus (a click on a button or on empty space), the scan would go nowhere. So a letter or digit typed while no
 * text field or dialog has focus is sent to the scan box instead.
 */
export function useScanFocus(ref: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || e.key === ' ') return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable="true"]')) return // already typing somewhere
      if (document.querySelector('[role="dialog"]')) return // a dialog owns the keyboard
      ref.current?.focus() // the character that started this key press then lands in the scan box
    }
    window.addEventListener('keydown', f, true)
    return () => window.removeEventListener('keydown', f, true)
  }, [ref])
}

export function useMsg() {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const run = useCallback(async <T,>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> => {
    try {
      const r = await fn()
      setMsg(okText ? { ok: true, text: okText } : null)
      return r
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Something went wrong.' })
      return undefined
    }
  }, [])
  /** For calls that return nothing (archive, restore...): true = it worked, false = it failed and the message is shown. */
  const attempt = useCallback(async (fn: () => Promise<unknown>, okText?: string): Promise<boolean> => {
    const r = await run(async () => { await fn(); return true }, okText)
    return r === true
  }, [run])
  const node = msg ? (
    <div className={`banner ${msg.ok ? 'good' : 'bad'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>
  ) : null
  return { msg, setMsg, run, attempt, node }
}

const MAX_PHOTO_PX = 1200
const MAX_BILL_PX = 2000 // a bill must stay readable

/** Decodes a picture with the browser engine (camera rotation respected), shrinks it to `max` px and returns JPEG bytes. */
async function toJpeg(f: File, max: number): Promise<Uint8Array> {
  const bmp = await createImageBitmap(f)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bmp.width * k))
  canvas.height = Math.max(1, Math.round(bmp.height * k))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff' // transparent PNGs become white, not black
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85))
  if (!blob) throw new Error('encode failed')
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * Opens the file picker, decodes the picture with the browser engine (JPG, PNG, WebP, BMP, GIF, AVIF; camera
 * rotation respected), shrinks it to 1,200 px and hands the JPEG to the main process. null = picker cancelled.
 */
export function pickPhoto(): Promise<{ file: string; dataUrl: string; name: string } | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.oncancel = () => resolve(null)
    input.onchange = async () => {
      const f = input.files?.[0]
      if (!f) return resolve(null)
      let jpeg: Uint8Array
      try {
        jpeg = await toJpeg(f, MAX_PHOTO_PX)
      } catch {
        return reject(new Error('That file could not be read as a photo. Choose a JPG, PNG or WebP picture.'))
      }
      window.api.catalogue.savePhoto(jpeg).then((r) => resolve({ ...r, name: f.name }), reject) // name = the file the user picked, shown on the row
    }
    input.click()
  })
}

export interface BillFile { file: string; name: string }

/** Asks for a photo or PDF of a supplier bill and uploads it as a temporary file. Nothing happens if the picker is cancelled. */
export function pickBillFile(onPicked: (v: BillFile) => void, onError: (text: string) => void): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*,application/pdf'
  input.onchange = async () => {
    const f = input.files?.[0]
    if (!f) return
    let bytes: Uint8Array
    try {
      bytes = f.type === 'application/pdf' || /\.pdf$/i.test(f.name) ? new Uint8Array(await f.arrayBuffer()) : await toJpeg(f, MAX_BILL_PX)
    } catch {
      return onError('That file could not be read. Choose a JPG, PNG or PDF of the bill.')
    }
    try { onPicked({ ...(await window.api.stock.saveBill(bytes)), name: f.name }) } catch (e) { onError(e instanceof Error ? e.message : 'The bill could not be uploaded.') }
  }
  input.click()
}

/** The "Supplier bill file" box: a photo or a PDF of the bill, uploaded now and kept when the stock is saved. */
export function BillFileField({ value, onChange, onError, disabled }: { value: BillFile | null; onChange: (v: BillFile | null) => void; onError: (text: string) => void; disabled?: boolean }) {
  const pick = () => pickBillFile(onChange, onError)
  return (
    <div className="f">
      <label>Supplier bill file</label>
      <div className="row" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
        <button type="button" className="btn" disabled={disabled} onClick={pick}>{value ? 'Change file' : 'Upload bill'}</button>
        {value && !disabled && (
          <>
            <span className="sub" title={value.name} style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value.name}</span>
            <button type="button" className="btn sm" aria-label="Remove bill file" onClick={() => onChange(null)}>✕</button>
          </>
        )}
      </div>
    </div>
  )
}

export const num = (s: string): number => (s.trim() === '' ? 0 : Number(s))
export const fmtDay = (iso: string): string => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
export const fmtDate = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Red hint under a mobile field once 10 digits are typed and they are not a valid Indian mobile (6, 7, 8 or 9 first). */
export function MobileHint({ value }: { value: string }) {
  return value.length === 10 && !isIndianMobile(value) ? <div className="sub" role="alert" style={{ color: 'var(--bad)', fontWeight: 600 }}>{MOBILE_MSG}</div> : null
}

/** A 4-digit PIN box with an eye button that shows or hides the digits. Only digits are kept. */
export function PinInput({ value, onChange, ...rest }: { value: string; onChange: (pin: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const [show, setShow] = useState(false)
  return (
    <span className="pin-box">
      <input {...rest} type={show ? 'text' : 'password'} inputMode="numeric" autoComplete="off" maxLength={rest.maxLength ?? 4} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />
      <button type="button" className="eye" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide PIN' : 'Show PIN'} aria-pressed={show} title={show ? 'Hide PIN' : 'Show PIN'}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {show && <line x1="3" y1="3" x2="21" y2="21" />}
        </svg>
      </button>
    </span>
  )
}
