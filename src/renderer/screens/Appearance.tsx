import { ACCENTS, LOOKS, LOOK_LABEL, useAppearance, type Look } from '../appearance'
import { Icon } from '../components/Icon'
import { Pills, Toggle } from '../components/Parts'

const HL = [['accent', 'Accent colour'], ['black', 'Black']] as const

const ABOUT: Record<Look, string> = {
  pill: 'Light grey, accent highlights, pill navigation',
  blue: 'Light side bar, white window, one accent colour'
}

/** Settings → Appearance: the look, the accent colour, Liquid Glass and Reduce animations. Applies at once, saved on this PC. */
export function AppearanceTab() {
  const ap = useAppearance()
  return (
    <>
      <div className="hd"><h3>Choose a look</h3><span className="sub">Applies at once, saved on this PC</span></div>
      <div className="themes">
        {LOOKS.map((l) => (
          <button key={l} type="button" className="tcard" aria-pressed={ap.look === l} onClick={(e) => ap.setLook(l, e)}>
            <Preview look={l} />
            <h4>{LOOK_LABEL[l]}{ap.look === l && <span className="chip acc">Active</span>}</h4>
            <div className="sub" style={{ marginTop: 3 }}>{ABOUT[l]}</div>
          </button>
        ))}
      </div>

      <div className="hd" style={{ marginTop: 18 }}><h3>Accent colour</h3><span className="sub">Works with both looks</span></div>
      <div className="swatches" role="radiogroup" aria-label="Accent colour">
        {ACCENTS.map(([id, name, hex]) => (
          <button key={id} type="button" className="swc" role="radio" aria-checked={ap.accent === id} onClick={(e) => ap.setAccent(id, e)}>
            <i style={{ background: hex }}><Icon name="check" /></i>{name}
          </button>
        ))}
      </div>

      {ap.look === 'pill' && (
        <div className="srow" style={{ marginTop: 10 }}>
          <div className="grow"><b>Selected menu colour</b><small>Colour of the selected menu icon, tab, rows and main buttons in Minimal Pills.</small></div>
          <Pills label="Selected menu colour" value={ap.hl} options={HL} onChange={(v) => ap.setHighlight(v)} />
        </div>
      )}
      <div className="srow" style={{ marginTop: ap.look === 'pill' ? 0 : 10 }}>
        <div className="grow"><b>Liquid Glass effect <span className="chip">Optional</span></b><small>Frosted glass over a soft colour wallpaper. Works with both looks. Needs a decent graphics card.</small></div>
        <Toggle on={ap.glass} label="Liquid Glass effect" onChange={(on, e) => ap.setGlass(on, e)} />
      </div>
      <div className="srow">
        <div className="grow"><b>Reduce animations</b><small>Turns off fades, charts drawing, sliding highlights and the glass background. Use on slow PCs.</small></div>
        <Toggle on={ap.reduce} label="Reduce animations" onChange={(on) => ap.setReduce(on)} />
      </div>
    </>
  )
}

/** A small drawing of the look, painted with that look's own tokens (data-theme on the preview) and the live accent. */
function Preview({ look }: { look: Look }) {
  const bars = [22, 30, 18, 34, 26, 38]
  return (
    <div className="prev" data-theme={look} aria-hidden="true">
      <div className={`pv pv-${look}`}>
        <div className="pv-side">
          <i className="pv-logo" />
          {look === 'pill' ? <><i className="pv-dot on" /><i className="pv-dot" /><i className="pv-dot" /></> : <><i className="pv-line on" /><i className="pv-line" /><i className="pv-line" /><i className="pv-line" /></>}
        </div>
        <div className="pv-main">
          {look === 'pill' && <div className="pv-tabs"><i /></div>}
          <div className="pv-kpis"><i className="hero" /><i /><i /></div>
          {look === 'pill'
            ? <div className="pv-chart">{bars.map((h, i) => <i key={i} style={{ height: h }} />)}</div>
            : <svg className="pv-line-chart" viewBox="0 0 200 60" preserveAspectRatio="none"><path d="M0 46 L30 34 L60 40 L95 20 L130 28 L165 10 L200 18" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" /></svg>}
        </div>
      </div>
    </div>
  )
}
