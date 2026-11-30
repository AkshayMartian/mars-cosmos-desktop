import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const alias = { '@shared': resolve(import.meta.dirname, 'src/shared') }

// The MARS server address built into the installed app (used when config.json and MARS_LICENCE_URL give none).
// Build for shops with:  $env:MARS_SERVER_URL='https://<backend address>'; npm run dist
// Without it the build uses the backend on this PC (mars-admin-backend, npm run dev): fine for testing here, useless on a shop PC.
const MARS_SERVER_URL = process.env['MARS_SERVER_URL'] || 'http://127.0.0.1:4100'

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin({ include: ['mongodb', 'nodemailer'] })], resolve: { alias }, define: { __MARS_SERVER_URL__: JSON.stringify(MARS_SERVER_URL) } },
  preload: { plugins: [externalizeDepsPlugin()], resolve: { alias } },
  renderer: { root: 'src/renderer', plugins: [react()], resolve: { alias } }
})
