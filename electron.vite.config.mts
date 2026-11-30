import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'

const alias = { '@shared': resolve(import.meta.dirname, 'src/shared') }

// The MARS server (mars-admin-backend) address built into the app: MARS_SERVER_URL from the environment or from .env
// (copy .env.example). Used when config.json and MARS_LICENCE_URL give none. Without it: the backend on this PC (port 4100).
const MARS_SERVER_URL = (process.env['MARS_SERVER_URL'] || loadEnv('', import.meta.dirname, 'MARS_')['MARS_SERVER_URL'] || 'http://127.0.0.1:4100').replace(/\/+$/, '')

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin({ include: ['mongodb', 'nodemailer'] })], resolve: { alias }, define: { __MARS_SERVER_URL__: JSON.stringify(MARS_SERVER_URL) } },
  preload: { plugins: [externalizeDepsPlugin()], resolve: { alias } },
  renderer: { root: 'src/renderer', plugins: [react()], resolve: { alias } }
})
