import { markUploaded, pendingUpload, setOnNewEntry } from '../errorLog'
import { setAfterBackup } from './backup'
import { licenceIdentity, serverRequest } from './licence'

/**
 * Every activated shop, online or offline mode: the entries of the error log go to the MARS server (POST /v1/errors/report) so
 * MARS sees a problem before the shop calls. The notes hold no customer or bill data; an offline shop's data itself stays on its
 * PC. Whenever the PC is connected to the internet and entries are waiting, they go: shortly after a
 * new error, a little after the app starts, every few minutes while some still wait, and when a backup has finished.
 * Never throws and never waits for the shop.
 */
const BATCH = 50
let running = false

export async function syncErrorLog(): Promise<{ sent: number; error?: string }> {
  if (running) return { sent: 0 }
  running = true
  try {
    let id: { key: string; machine: string }
    try { id = licenceIdentity() } catch { return { sent: 0 } } // not activated yet: nothing to send with
    let sent = 0
    for (;;) {
      const batch = pendingUpload().slice(0, BATCH)
      if (!batch.length) break
      await serverRequest('POST', '/v1/errors/report', { ...id, entries: batch })
      markUploaded(batch[batch.length - 1]!.seq)
      sent += batch.length
    }
    return { sent }
  } catch (e) {
    return { sent: 0, error: e instanceof Error ? e.message : 'The MARS server did not accept it.' } // no internet, or the server is busy: the entries wait and go with the next try
  } finally {
    running = false
  }
}

const AFTER_ERROR_MS = 10_000 // a new error goes soon, several in a row go together
const AFTER_START_MS = 20_000
const RETRY_MS = 5 * 60_000

/** Sends what is waiting, if the PC is online. */
async function attempt(isOnline: () => boolean): Promise<void> {
  try { if (isOnline() && pendingUpload(1).length) await syncErrorLog() } catch { /* tried again later */ }
}

/** Starts the automatic upload. `isOnline` tells whether the PC has internet. Returns a function that stops it (tests). */
export function startErrorUpload(isOnline: () => boolean): () => void {
  let soon: ReturnType<typeof setTimeout> | null = null
  const plan = (ms: number): void => {
    if (soon) return
    soon = setTimeout(() => { soon = null; void attempt(isOnline) }, ms)
  }
  setOnNewEntry(() => plan(AFTER_ERROR_MS))
  setAfterBackup(() => plan(0))
  const first = setTimeout(() => void attempt(isOnline), AFTER_START_MS)
  const every = setInterval(() => void attempt(isOnline), RETRY_MS)
  return () => {
    clearTimeout(first); clearInterval(every)
    if (soon) clearTimeout(soon)
    setOnNewEntry(null); setAfterBackup(null)
  }
}
