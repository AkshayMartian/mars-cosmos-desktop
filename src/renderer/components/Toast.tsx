import { useEffect, useState } from 'react'

/** Shows a short message at the bottom for about 2 seconds. Anything can ask for one with `toast('text')`. */
export const toast = (text: string): void => { window.dispatchEvent(new CustomEvent('mars:toast', { detail: text })) }

export function ToastHost() {
  const [msg, setMsg] = useState<{ text: string; n: number } | null>(null)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    const f = (e: Event) => {
      setMsg((m) => ({ text: (e as CustomEvent<string>).detail, n: (m?.n ?? 0) + 1 }))
      clearTimeout(t)
      t = setTimeout(() => setMsg(null), 2100)
    }
    window.addEventListener('mars:toast', f)
    return () => { window.removeEventListener('mars:toast', f); clearTimeout(t) }
  }, [])
  return msg ? <div className="toast" role="status" key={msg.n}>{msg.text}</div> : null
}
