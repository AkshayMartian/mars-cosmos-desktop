import { useEffect, useRef } from 'react'

/** Green "saved" popup over a blurred screen. Closes by itself (or on a click, Enter or Esc), then `onClose` runs once. */
export function SavedPopup({ text, onClose }: { text: string; onClose: () => void }) {
  const card = useRef<HTMLButtonElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const done = useRef(false)
  const finish = () => { if (!done.current) { done.current = true; close.current() } }
  useEffect(() => {
    card.current?.focus() // so a second Enter closes the popup instead of pressing Save again
    const t = setTimeout(finish, 1600)
    return () => clearTimeout(t)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="savedpop" role="alertdialog" aria-label={text} onClick={finish}>
      <button ref={card} type="button" onClick={finish} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); finish() } }}>
        <svg viewBox="0 0 24 24" width="54" height="54" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m7.5 12.5 3 3 6-6.5" /></svg>
        <span>{text}</span>
      </button>
    </div>
  )
}
