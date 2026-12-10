import { useEffect, useState, type ReactNode } from 'react'

/**
 * Draws a long list in batches: the first `size` items, then the next batch as the end of the list comes near. A shop with a
 * thousand products would otherwise draw a thousand cards (each asking for its photos) every time the screen opens.
 * `resetKey` = what the list is filtered by: when it changes, the list starts from the top again.
 */
export function useChunk<T>(items: T[], resetKey: string, size = 40): { shown: T[]; more: ReactNode } {
  const [state, setState] = useState({ key: resetKey, n: size })
  const n = state.key === resetKey ? state.n : size
  const [end, setEnd] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!end) return
    // scrollMargin: also look ahead inside a panel that scrolls by itself, not only inside the window
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setState({ key: resetKey, n: n + size }) }, { rootMargin: '600px', scrollMargin: '600px' } as IntersectionObserverInit)
    io.observe(end)
    return () => io.disconnect()
  }, [end, n, size, resetKey])
  return { shown: items.slice(0, n), more: n < items.length ? <div ref={setEnd} aria-hidden="true" style={{ height: 1, gridColumn: '1 / -1' }} /> : null }
}
