import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// fonts ship with the app (it works offline): Inter (Minimal Pills), Plus Jakarta Sans (Deep Blue Pro), JetBrains Mono (codes)
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/800.css'
import '@fontsource/plus-jakarta-sans/500.css'
import '@fontsource/plus-jakarta-sans/600.css'
import '@fontsource/plus-jakarta-sans/700.css'
import '@fontsource/plus-jakarta-sans/800.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/600.css'
import { App } from './App'
import { LogViewer } from './screens/LogViewer'
import { AppearanceProvider, paint } from './appearance'
import './theme.css'
import './styles.css'

// anything a screen did not catch goes to the error log on this PC
const report = (where: string, e: unknown): void => {
  const err = e instanceof Error ? e : new Error(String(e))
  void window.api.log.renderer({ where, message: err.message, stack: err.stack ?? '' }).catch(() => undefined)
}
window.addEventListener('error', (ev) => report(location.hash || 'screen', ev.error ?? ev.message))
window.addEventListener('unhandledrejection', (ev) => report(location.hash || 'screen', ev.reason))

paint() // before the first paint: the saved look, accent and glass show at once

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppearanceProvider>
      {location.hash.startsWith('#logview=') ? <LogViewer file={decodeURIComponent(location.hash.slice(9))} /> : <App />}
    </AppearanceProvider>
  </StrictMode>
)
