import { markUploaded, pendingUpload } from '../errorLog'
import { cloudEnabled } from './cloudBackup'
import { licenceIdentity, serverRequest } from './licence'

/**
 * Online shops only: new entries of the error log go to the MARS server (POST /v1/errors/report) so MARS sees a problem
 * before the shop calls. An offline shop (data on this PC only) never uploads anything: its owner saves a report from
 * Settings → Help and sends it. Called whenever a backup has finished (a daily one, at day end, Back up now); never throws and never waits for the shop.
 */
const BATCH = 50
let running = false

export async function syncErrorLog(): Promise<{ sent: number; error?: string }> {
  if (running) return { sent: 0 }
  running = true
  try {
    if (!cloudEnabled()) return { sent: 0 }
    const id = licenceIdentity()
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
