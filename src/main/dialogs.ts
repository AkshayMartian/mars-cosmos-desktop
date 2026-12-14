import { app, BrowserWindow, dialog } from 'electron'
import { release } from 'node:os'
import { fileStamp, reportText } from './errorLog'
import { LOG_PASSWORD, lockText } from './logCrypt'
import { openLogFile } from './logViewer'
import { licenceStatus } from './services/licence'
import { writeFile } from 'node:fs/promises'
import type { ImportPreview } from '@shared/catalogue'
import { previewFile, templateBuffer } from './services/importer'
import { requireRole } from './services/session'

/** Native file dialogs. Kept apart from services so those stay free of Electron and testable. */

export async function saveImportTemplate(): Promise<string | null> {
  requireRole('owner', 'manager')
  const r = await dialog.showSaveDialog({ defaultPath: 'mars-products-template.xlsx', filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
  if (r.canceled || !r.filePath) return null
  await writeFile(r.filePath, await templateBuffer())
  return r.filePath
}

/** Settings → Help → Save error report: the log as one text file the shop can send to MARS support. Asked where to save at that moment. */
export async function saveErrorReport(): Promise<string | null> {
  requireRole('owner', 'manager')
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  const o = { defaultPath: `mars-error-report-${fileStamp()}.marslog`, filters: [{ name: 'MARS error report (needs a password to open)', extensions: ['marslog'] }] }
  const r = win ? await dialog.showSaveDialog(win, o) : await dialog.showSaveDialog(o)
  if (r.canceled || !r.filePath) return null
  const l = licenceStatus()
  await writeFile(r.filePath, lockText(reportText({ Saved: new Date().toISOString(), Windows: release(), Licence: `${l.state} · ${l.mode ?? ''}`, Version: app.getVersion() }), LOG_PASSWORD), 'utf8')
  return r.filePath
}

/** Settings → Help → Open a report: choose a saved report file (the password is asked next, in the screen). */
export async function pickErrorReport(): Promise<string | null> {
  requireRole('owner', 'manager')
  const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'MARS error report', extensions: ['marslog'] }] })
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
}

/** The text of a saved report, opened with the password. A wrong password gives a plain message. */
export async function readErrorReport(path: string, password: string): Promise<string> {
  requireRole('owner', 'manager')
  return openLogFile(path, password)
}

export async function chooseImportFile(): Promise<ImportPreview | null> {
  requireRole('owner', 'manager')
  const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Excel or CSV', extensions: ['xlsx', 'csv'] }] })
  if (r.canceled || !r.filePaths[0]) return null
  return previewFile(r.filePaths[0])
}
