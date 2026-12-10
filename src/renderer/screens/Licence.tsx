import { useEffect, useState } from 'react'
import { MARS_CONTACT_URL } from '@shared/review'
import type { LicenceInfo } from '@shared/licence'
import { KEY_MSG, KEY_RE, formatKey, responseCodeProblem } from '@shared/licence'
import { MOBILE_MSG, cleanMobile, isIndianMobile } from '@shared/mobile'
import { useMsg } from '../ui'

const dmy = (iso: string | null): string => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '')

/** First screen of a new install: nothing else opens until this PC is activated with the key and the owner's mobile (the MARS server checks them). */
export function Activate({ info, onDone }: { info: LicenceInfo | null; onDone: (l: LicenceInfo) => void }) {
  const [key, setKey] = useState('')
  const [mobile, setMobile] = useState('')
  const [busy, setBusy] = useState(false)
  const { run, node, setMsg } = useMsg()

  const go = async () => {
    setBusy(true)
    const l = await run(() => window.api.licence.activateOnline(key, mobile))
    setBusy(false)
    if (l) onDone(l)
  }
  const keyOk = KEY_RE.test(key)
  const mobileOk = isIndianMobile(mobile)

  return (
    <div className="login">
      <div className="lcard">
        <div><div className="sub">Welcome to Mars Cosmos</div><h1>Activate this PC</h1></div>
        {info?.state === 'invalid' && <div className="banner bad" role="alert">{info.problem}</div>}
        <p>Type the key MARS sent you on WhatsApp. The PC needs internet only this once.</p>
        <div className="f"><label htmlFor="ac-k">Activation key</label>
          <input id="ac-k" className="mono" autoFocus placeholder="MARS-XXXX-XXXX-XXXX" autoComplete="off" spellCheck={false} value={key} aria-invalid={!!key && !keyOk} onChange={(e) => { setKey(formatKey(e.target.value)); setMsg(null) }} />
          {key.length >= 19 && !keyOk ? <div role="alert" style={{ color: 'var(--bad)', fontWeight: 600, fontSize: 13 }}>{KEY_MSG}</div> : <div className="hint">Example: MARS-7K2Q-9XFD-4LPA. The dashes are added for you.</div>}</div>
        <div className="f"><label htmlFor="ac-m">Owner's mobile number</label>
          <input id="ac-m" inputMode="numeric" placeholder="10 digits" value={mobile} aria-invalid={mobile.length === 10 && !mobileOk} onChange={(e) => setMobile(cleanMobile(e.target.value))} />
          {mobile.length === 10 && !mobileOk ? <div role="alert" style={{ color: 'var(--bad)', fontWeight: 600, fontSize: 13 }}>{MOBILE_MSG}</div> : null}</div>
        <button className="btn p lg" disabled={busy || !keyOk || !mobileOk} onClick={() => void go()}>{busy ? 'Checking…' : 'Activate'}</button>
        {node}
      </div>
    </div>
  )
}

/** Settings → Licence: what the licence is and a link to the MARS site to check with them. Renewal by code is on the Licence expired screen. */
export function LicenceTab({ onChange }: { onChange?: (l: LicenceInfo) => void }) {
  const [info, setInfo] = useState<LicenceInfo | null>(null)
  const { run, node } = useMsg()
  useEffect(() => { void run(() => window.api.licence.status()).then((l) => l && setInfo(l)) }, [run])
  const changed = (l: LicenceInfo) => { setInfo(l); onChange?.(l) }
  if (!info) return <div className="empty">Loading…</div>
  const chip = info.state === 'expired' ? <span className="chip bad">Expired</span>
    : info.state === 'expiring' ? <span className="chip warn">{info.daysLeft === 0 ? 'Last day' : `${info.daysLeft} days left`}</span>
    : info.state === 'active' ? <span className="chip good">Active</span> : <span className="chip muted">Not activated</span>
  return (
    <>
      {node}
      {info.staleCheck && <div className="banner" role="status">This PC has not reached the MARS server for {info.checkedDaysAgo} days. Billing still works; connect to the internet when you can.</div>}
      <div className="tw"><table><tbody>
        <tr><th scope="row">Status</th><td>{chip}{info.kind === 'trial' && <> <span className="chip muted">Free trial</span></>}</td></tr>
        <tr><th scope="row">Shop</th><td>{info.shopName || '—'}</td></tr>
        <tr><th scope="row">Plan</th><td>{info.plan || '—'}{info.mode ? ` · ${info.mode === 'cloud' ? 'Online (cloud backup)' : 'Offline (this PC only)'}` : ''}{info.counters ? ` · ${info.counters} counter${info.counters > 1 ? 's' : ''}` : ''}</td></tr>
        <tr><th scope="row">Valid till</th><td>{dmy(info.expires) || '—'}</td></tr>
        <tr><th scope="row">PC ID</th><td className="mono">{info.machine}</td></tr>
      </tbody></table></div>
      <div className="row">
        <a className="btn" href={MARS_CONTACT_URL} target="_blank" rel="noopener noreferrer">Check with MARS now</a>
      </div>
    </>
  )
}

/** Shown instead of the whole application when the licence has expired. Only renewing is possible; the data is untouched. */
export function Expired({ info, onDone }: { info: LicenceInfo; onDone: (l: LicenceInfo) => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const { run, node, setMsg } = useMsg()
  const problem = responseCodeProblem(code)
  const go = async (fn: () => Promise<LicenceInfo>, okText?: string) => {
    setBusy(true)
    const l = await run(fn, okText)
    setBusy(false)
    if (l) { setMsg(null); onDone(l) }
  }
  return (
    <div className="login">
      <div className="lcard">
        <div><div className="sub">{info.shopName || 'Mars Cosmos'}</div><h1>Licence expired</h1></div>
        <div className="banner bad" role="alert">The licence ended on {dmy(info.expires)}. The application is locked until it is renewed. Your data is safe; nothing has been deleted.</div>
        <p>Renew over the internet, or call MARS support with this PC ID and type the renewal code they give you.</p>
        <div className="f"><label>PC ID</label><div className="mono">{info.machine}</div></div>
        <button className="btn" disabled={busy} onClick={() => void go(() => window.api.licence.refresh())}>{busy ? 'Checking…' : 'Renew over the internet'}</button>
        <div className="f"><label htmlFor="ex-c">Renewal code</label>
          <textarea id="ex-c" rows={3} className="mono" placeholder="MARSL1.…" value={code} aria-invalid={!!problem} onChange={(e) => { setCode(e.target.value); setMsg(null) }} />
          {problem && <div role="alert" style={{ color: 'var(--bad)', fontWeight: 600, fontSize: 13 }}>{problem}</div>}</div>
        <button className="btn p lg" disabled={busy || !code.trim() || !!problem} onClick={() => void go(async () => window.api.licence.activateCode(code))}>Renew</button>
        {node}
      </div>
    </div>
  )
}
