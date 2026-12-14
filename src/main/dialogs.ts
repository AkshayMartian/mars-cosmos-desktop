import { app, BrowserWindow, dialog } from 'electron'
import { release } from 'node:os'
import { reportText } from './errorLog'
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
  const o = { defaultPath: `mars-error-report-${new Date().toISOString().slice(0, 10)}.txt`, filters: [{ name: 'Text file', extensions: ['txt'] }] }
  const r = win ? await dialog.showSaveDialog(win, o) : await dialog.showSaveDialog(o)
  if (r.canceled || !r.filePath) return null
  const l = licenceStatus()
  await writeFile(r.filePath, reportText({ Saved: new Date().toISOString(), Windows: release(), Licence: `${l.state} · ${l.mode ?? ''}`, Version: app.getVersion() }), 'utf8')
  return r.filePath
}

export async function chooseImportFile(): Promise<ImportPreview | null> {
  requireRole('owner', 'manager')
  const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Excel or CSV', extensions: ['xlsx', 'csv'] }] })
  if (r.canceled || !r.filePaths[0]) return null
  return previewFile(r.filePaths[0])
}
