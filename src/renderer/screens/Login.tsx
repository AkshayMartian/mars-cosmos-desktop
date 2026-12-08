import { useEffect, useRef, useState } from 'react'
import type { StaffPublic } from '@shared/types'
import { Avatar } from '../components/Parts'

const roleName: Record<StaffPublic['role'], string> = { owner: 'Owner', manager: 'Manager', cashier: 'Cashier', store: 'Store staff' }

/** Staff tiles → PIN pad (keyboard works too) → forced new-PIN step when the PIN is still the default. */
export function Login({ logo, onDone }: { logo?: string; onDone: (s: StaffPublic) => void }) {
  const [staff, setStaff] = useState<StaffPublic[]>([])
  const [sel, setSel] = useState<StaffPublic | null>(null)
  const [pin, setPin] = useState('')
  const [pin2, setPin2] = useState('')
  const [err, setErr] = useState('')
  const [newPin, setNewPin] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [note, setNote] = useState('')
  const busy = useRef(false)

  // until the owner adds the team there is one profile (the owner): choose it straight away
  useEffect(() => { void window.api.auth.staff().then((list) => { setStaff(list); if (list.length === 1) setSel(list[0]!) }) }, [])

  const len = 4 // every PIN is exactly 4 digits

  async function submit(value = pin) {
    if (!sel || busy.current) return
    busy.current = true
    const r = await window.api.auth.login(sel.id, value).catch(() => null)
    busy.current = false
    setPin('')
    if (!r) return setErr('Could not log in.')
    if (!r.ok) return setErr(r.error ?? 'Could not log in.')
    setErr('')
    if (r.mustChangePin) return setNewPin(true)
    onDone(r.staff!)
  }

  async function saveNewPin() {
    if (pin !== pin2) return setErr('The two PINs do not match.')
    const r = await window.api.auth.changePin(pin)
    if (!r.ok || !r.staff) { setPin(''); setPin2(''); return setErr(r.error ?? 'Could not save PIN.') }
    onDone(r.staff)
  }

  // No OK button: the 4th digit signs in.
  useEffect(() => { if (sel && !newPin && !forgot && pin.length === len) void submit(pin) }, [pin]) // eslint-disable-line react-hooks/exhaustive-deps

  // Physical keyboard on the PIN pad (only while no text box has focus).
  useEffect(() => {
    if (!sel || newPin) return
    const onKey = (e: KeyboardEvent) => {
      if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement?.tagName ?? ''))) return
      if (/^\d$/.test(e.key)) setPin((p) => (p.length < 4 ? p + e.key : p))
      else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (forgot && sel) return <ForgotPin who={sel} onBack={(m) => { setForgot(false); setPin(''); setErr(''); setNote(m ?? '') }} />

  if (newPin && sel) {
    return (
      <div className="login">
        <div className="lcard">
          <div><div className="sub">{sel.name} · {roleName[sel.role]}</div><h1>Set your own PIN</h1></div>
          <p>You are using the default PIN. Choose a new {len}-digit PIN that only you know.</p>
          <div className="f"><label htmlFor="np1">New PIN</label>
            <input id="np1" type="password" inputMode="numeric" maxLength={len} className="big" autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} /></div>
          <div className="f"><label htmlFor="np2">Confirm new PIN</label>
            <input id="np2" type="password" inputMode="numeric" maxLength={len} className="big" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => e.key === 'Enter' && void saveNewPin()} /></div>
          <div className="err" role="alert">{err}</div>
          <button className="btn p lg" onClick={() => void saveNewPin()}>Save PIN and continue</button>
        </div>
      </div>
    )
  }

  return (
    <div className="login">
      <div className="lcard">
        <div className="lbrand">{logo && <i><img src={logo} alt="" /></i>}<span>Mars Cosmos</span></div>
        <div><h1 style={{ fontSize: 18 }}>Who is billing today?</h1></div>
        <div className="tiles">
          {staff.map((s) => (
            <button key={s.id} className="tile" aria-pressed={s.id === sel?.id} onClick={() => { setSel(s); setPin(''); setErr(''); setNote('') }}>
              <Avatar name={s.name} /><b>{s.name}</b><span>{roleName[s.role]}</span>
            </button>
          ))}
        </div>
        {sel ? (
          <>
            <div className={`dots${err ? ' err' : ''}`} key={err} aria-label="PIN entered">{Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
            <div className="pad">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <button key={n} onClick={() => setPin((p) => (p.length < 4 ? p + n : p))}>{n}</button>)}
              <span />
              <button onClick={() => setPin((p) => (p.length < 4 ? p + '0' : p))}>0</button>
              <button aria-label="Delete" onClick={() => setPin((p) => p.slice(0, -1))}>⌫</button>
            </div>
          </>
        ) : <p className="sub" style={{ textAlign: 'center' }}>Tap your name, then type your PIN (keyboard works too).</p>}
        <div className="err" role="alert">{err}</div>
        {note && <div role="status" style={{ textAlign: 'center', color: 'var(--good-ink)', fontWeight: 600 }}>{note}</div>}
        {sel?.role === 'owner' && <button className="btn sm" style={{ alignSelf: 'center' }} onClick={() => { setForgot(true); setErr(''); setNote('') }}>Forgot PIN?</button>}
      </div>
    </div>
  )
}

/**
 * Owner "Forgot PIN". Two ways back in: (1) online: the MARS server emails a link to the owner's email on file, the app shows a masked hint
 * of the address and checks every few seconds until the owner has chosen the new PIN on the web page; (2) the recovery code made in
 * Settings → Staff plus a new PIN, which works without internet. Other staff have no Forgot PIN here: the owner (or a manager) sets their
 * PIN in Settings → Staff.
 */
function ForgotPin({ who, onBack }: { who: StaffPublic; onBack: (message?: string) => void }) {
  const [phase, setPhase] = useState<'choose' | 'starting' | 'waiting' | 'failed' | 'expired' | 'code'>('choose')
  const [rcode, setRcode] = useState('')
  const [np1, setNp1] = useState('')
  const [np2, setNp2] = useState('')
  const [busy, setBusy] = useState(false)
  const [hint, setHint] = useState('')
  const [left, setLeft] = useState(0)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)

  async function start() {
    setPhase('starting'); setErr(''); setNote('')
    try {
      const r = await window.api.auth.forgotPinStart()
      setHint(r.emailHint); setLeft(r.resendsLeft); setPhase('waiting')
    } catch (e) { setErr(msg(e, 'Could not start the PIN reset.')); setPhase('failed') }
  }
  // the email is sent only when the owner chooses it (below), not when this screen opens

  // check the server every few seconds while waiting; a dropped connection shows a message and keeps trying
  useEffect(() => {
    if (phase !== 'waiting') return
    let stop = false
    const tick = async () => {
      try {
        const r = await window.api.auth.forgotPinStatus()
        if (stop) return
        if (r.status === 'applied') return onBack('PIN changed. Log in with your new PIN.')
        if (r.status === 'expired') return setPhase('expired')
        setErr('')
      } catch (e) { if (!stop) setErr(msg(e, 'Could not check the PIN reset.')) }
    }
    const t = setInterval(() => void tick(), 4000)
    return () => { stop = true; clearInterval(t) }
  }, [phase, onBack])

  async function resend() {
    setErr(''); setNote('')
    try {
      const r = await window.api.auth.forgotPinResend()
      setHint(r.emailHint); setLeft(r.resendsLeft); setNote('Email sent again.')
    } catch (e) { setErr(msg(e, 'Could not send the email again.')) }
  }

  /** The recovery code from Settings → Staff, typed as XXXX-XXXX-XXXX (the dashes are added), plus a new 4-digit PIN. */
  const fmtCode = (v: string) => (v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12).match(/.{1,4}/g) ?? []).join('-')
  async function submitCode() {
    setErr('')
    if (rcode.replace(/-/g, '').length < 12) return setErr('Type the whole recovery code (12 letters and numbers).')
    if (!/^\d{4}$/.test(np1)) return setErr('The new PIN must be 4 digits.')
    if (np1 !== np2) return setErr('The two PINs are not the same.')
    setBusy(true)
    try {
      await window.api.auth.resetOwnerPin(rcode, np1)
      onBack('PIN changed. Log in with your new PIN. Your recovery code is used up: make a new one in Settings → Staff.')
    } catch (e) { setErr(msg(e, 'Could not change the PIN.')); setBusy(false) }
  }

  return (
    <div className="login">
      <div className="lcard">
        <div><div className="sub">{who.name} · {roleName[who.role]}</div><h1>Forgot PIN</h1></div>
        {phase === 'choose' && (
          <>
            <p>How do you want to get back in?</p>
            <button className="btn p lg" onClick={() => void start()}>Email me a link</button>
            <div className="sub">Needs internet. A link goes to the email MARS has for your shop.</div>
            <button className="btn lg" onClick={() => { setErr(''); setPhase('code') }}>I have my recovery code</button>
            <div className="sub">The code you wrote down in Settings → Staff. Works without internet.</div>
            <button className="btn" style={{ alignSelf: 'center' }} onClick={() => onBack()}>Back</button>
          </>
        )}
        {phase === 'code' && (
          <>
            <p>Type the recovery code, then choose a new 4-digit PIN.</p>
            <div className="f"><label htmlFor="rc-c">Recovery code</label>
              <input id="rc-c" className="big mono" autoFocus autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX-XXXX" value={rcode} onChange={(e) => setRcode(fmtCode(e.target.value))} /></div>
            <div className="f"><label htmlFor="rc-p1">New PIN</label>
              <input id="rc-p1" type="password" inputMode="numeric" maxLength={4} className="big" value={np1} onChange={(e) => setNp1(e.target.value.replace(/\D/g, ''))} /></div>
            <div className="f"><label htmlFor="rc-p2">Confirm new PIN</label>
              <input id="rc-p2" type="password" inputMode="numeric" maxLength={4} className="big" value={np2} onChange={(e) => setNp2(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && void submitCode()} /></div>
            <div className="err" role="alert">{err}</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
              <button className="btn" onClick={() => { setErr(''); setPhase('choose') }}>Back</button>
              <button className="btn p" disabled={busy} onClick={() => void submitCode()}>Set new PIN</button>
            </div>
          </>
        )}
        {phase === 'starting' && <p role="status">Contacting MARS…</p>}
        {phase === 'failed' && (
          <>
            <div className="err" role="alert">{err}</div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
              <button className="btn" onClick={() => setPhase('choose')}>Back</button>
              <button className="btn" onClick={() => { setErr(''); setPhase('code') }}>Use recovery code</button>
              <button className="btn p" onClick={() => void start()}>Try again</button>
            </div>
          </>
        )}
        {phase === 'expired' && (
          <>
            <p>The link has expired or was already used. Send a new email to try again.</p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
              <button className="btn" onClick={() => setPhase('choose')}>Back</button>
              <button className="btn p" onClick={() => void start()}>Send a new email</button>
            </div>
          </>
        )}
        {phase === 'waiting' && (
          <>
            <p>We sent a link to <b>{hint}</b>. Open it on your phone or any computer and choose a new 4-digit PIN.</p>
            <p role="status" style={{ fontWeight: 600 }}>Waiting for you to set the new PIN…</p>
            <div className="err" role="alert">{err}</div>
            {note && <div role="status" style={{ color: 'var(--good)', fontWeight: 600 }}>{note}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
              <button className="btn" onClick={() => onBack()}>Back</button>
              <button className="btn" disabled={left <= 0} onClick={() => void resend()} title={left <= 0 ? 'The email was already sent three times' : undefined}>Resend email{left > 0 ? ` (${left} left)` : ''}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
