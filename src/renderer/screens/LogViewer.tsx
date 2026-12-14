import { useState } from 'react'

/** The small window a double-click on a locked .marslog file opens: asks for the password, then shows the log. */
export function LogViewer({ file }: { file: string }) {
  const [pw, setPw] = useState('')
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const name = file.split(/[\\/]/).pop() ?? file
  const open = async () => {
    try { setText(await window.api.log.openFile(file, pw)); setErr('') } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 20, background: 'var(--bg, #f4f6fa)' }}>
      <div className="card" style={{ width: 'min(760px, 100%)', display: 'flex', flexDirection: 'column', gap: 12, padding: 22 }}>
        <h2 style={{ margin: 0 }}>MARS error log</h2>
        <div className="sub">{name}</div>
        {text === null ? (
          <>
            <div className="f"><label htmlFor="lvpw">Password</label>
              <input id="lvpw" type="password" autoFocus autoComplete="off" value={pw} onChange={(e) => { setPw(e.target.value); setErr('') }} onKeyDown={(e) => { if (e.key === 'Enter' && pw) void open() }} />
            </div>
            <div className="err" role="alert">{err}</div>
            <div className="mfoot"><button className="btn" onClick={() => window.close()}>Close</button><button className="btn p" disabled={!pw} onClick={() => void open()}>Open</button></div>
          </>
        ) : (
          <>
            <pre className="receipt" style={{ maxHeight: '65vh', overflow: 'auto', whiteSpace: 'pre-wrap', margin: 0 }}>{text}</pre>
            <div className="mfoot"><button className="btn p" onClick={() => window.close()}>Close</button></div>
          </>
        )}
      </div>
    </div>
  )
}
