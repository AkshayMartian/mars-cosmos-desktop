import { app, BrowserWindow, shell } from 'electron'
import { externalLinkAllowed } from '@shared/review'
import { startLogoSync, storedIcon } from './logo'
import icon from '../../build/icon.ico?asset'
import { join } from 'node:path'
import { resolveDbPath, resolveLicenceServer } from './config'
import { deactivateIfReinstalled, refreshLicence, setLicenceServer } from './services/licence'
import { syncShopProfile } from './services/shopSync'
import { openDb } from './db'
import { registerIpc } from './ipc'
import { enableSerialsEverywhere } from './services/catalogue'
import { purgeTemp, setPhotoDir } from './photoStore'
import { autoBackupIfDue, setBackupDir } from './services/backup'
import { isWipeRequest, wipeShopData } from './wipe'
import { adoptFileEntries, initErrorLog, logError } from './errorLog'
import { syncErrorLog } from './services/errorSync'

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    icon: storedIcon() ?? icon, // the downloaded logo if there is one, else the built-in icon
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (externalLinkAllowed(url)) void shell.openExternal(url) // the Google help pages and the shop's Google review link (Settings → Receipt)
    // WHATSAPP-FUTURE: if (url.startsWith('https://wa.me/')) void shell.openExternal(url) // WhatsApp click-to-chat only
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) void win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

// The uninstaller's "Delete all shop data": delete the database and the app's backups, then exit (no window, nothing else starts).
const wiping = isWipeRequest(process.argv, process.env)
if (wiping) {
  try { wipeShopData(app.getPath('userData')) } catch (e) { console.error('[mars-pos] wipe:', e instanceof Error ? e.message : e) }
  app.exit(0)
}

// One copy of the app per PC: a second launch brings the open window forward.
if (!wiping && !app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => {
  const w = BrowserWindow.getAllWindows()[0]
  if (w) { if (w.isMinimized()) w.restore(); w.focus() }
})

app.whenReady().then(() => {
  if (wiping) return
  // the error log first: it must work even when the database does not
  initErrorLog(join(app.getPath('userData'), 'logs'), app.getVersion())
  process.on('uncaughtException', (e) => { logError('crash', 'main', e); console.error('[mars-pos] uncaught:', e) })
  process.on('unhandledRejection', (e) => { logError('crash', 'main (promise)', e); console.error('[mars-pos] unhandled:', e) })
  app.on('render-process-gone', (_e, _wc, d) => { logError('crash', 'window', new Error('The window stopped: ' + d.reason)) })
  const dbPath = resolveDbPath(app.getPath('userData'))
  console.log(`[mars-pos] database: ${dbPath}`)
  openDb(dbPath)
  adoptFileEntries() // errors from before the database was open (or while it was broken) go into the table
  deactivateIfReinstalled(app.getPath('userData')) // uninstalled and installed again: ask for the activation key
  enableSerialsEverywhere() // every product has serial numbers; stock already in the shop gets its serials once
  setPhotoDir(join(app.getPath('userData'), 'photos'))
  purgeTemp(24 * 60 * 60 * 1000) // photos chosen but never saved
  setBackupDir(join(app.getPath('userData'), 'backups')) // until a USB / second-disk folder is chosen in Settings
  registerIpc()
  // licence server: MARS_LICENCE_URL / config.json, else MARS_SERVER_URL from .env (built in; set MARS_LICENCE_URL=http://localhost:4000 for the fake test server, npm run licence-server)
  const configuredServer = resolveLicenceServer(app.getPath('userData'))
  setLicenceServer(configuredServer || __MARS_SERVER_URL__)
  if (!configuredServer && !app.isPackaged) {
    // development only: stand in for the admin portal, with its secrets read from .local-server/ (git-ignored, never packaged). Without that folder the app uses MARS_SERVER_URL (.env).
    void import('./devserver')
      .then((m) => m.startDevServer(app.getAppPath()))
      .then((srv) => { if (srv) { setLicenceServer(srv.url); app.on('will-quit', () => void srv.close()) } })
      .catch((e: unknown) => console.error('[mars-pos] embedded dev server not started:', e instanceof Error ? e.message : e))
      .finally(() => void refreshLicence().finally(() => void syncShopProfile()))
  } else void refreshLicence().finally(() => void syncShopProfile()) // about weekly while online; never blocks the shop
  // shop name / phone saved while offline reach MARS at the next check
  setInterval(() => void refreshLicence().finally(() => void syncShopProfile()), 6 * 60 * 60 * 1000)
  startLogoSync() // first start with internet downloads the logo into the database; later starts only act if its address changed
  autoBackupIfDue()
  // A shop that leaves the app open all night still gets its daily backup: look again every hour.
  setInterval(autoBackupIfDue, 60 * 60 * 1000)
  // online shops: new entries of the error log go to MARS (offline shops never upload; they save a report in Settings → Help)
  setTimeout(() => void syncErrorLog(), 30_000)
  setInterval(() => void syncErrorLog(), 60 * 60 * 1000)
  createWindow()
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})

app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit())
