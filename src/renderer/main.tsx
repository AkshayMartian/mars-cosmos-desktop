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
import { AppearanceProvider, paint } from './appearance'
import './theme.css'
import './styles.css'

paint() // before the first paint: the saved look, accent and glass show at once

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppearanceProvider>
      <App />
    </AppearanceProvider>
  </StrictMode>
)
