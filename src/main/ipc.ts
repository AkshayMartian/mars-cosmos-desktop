import { logError, logFolder, summary as logSummary } from './errorLog'
import { cloudBackupNow, cloudLatest } from './services/cloudBackup'
import { ipcMain, shell } from 'electron'
import { openLogFile } from './logViewer'
import { chooseImportFile, pickErrorReport, readErrorReport, saveErrorReport, saveImportTemplate } from './dialogs'
import { listActiveStaff, login, logout } from './services/auth'
import * as licence from './services/licence'
import { listApprovers } from './services/approval'
import { addExpense, closeDay, daySummary } from './services/dayend'
import * as billing from './services/billing'
import * as bills from './services/bills'
import * as cat from './services/catalogue'
import { celebrationsToday, createCustomer, deleteCustomer, findCustomerByMobile, getCustomer, listCustomers, saveCustomer } from './services/customers'
import { commitImport } from './services/importer'
import * as alterations from './services/alterations'
import { appInfo, markTourDone, mySalesToday } from './services/settings'
import { logoDataUri } from './services/branding'
import { createRecoveryCode, resetOwnerPin, resetPinByApprover } from './services/pinreset'
import { checkOwnerReset, resendOwnerReset, startOwnerReset } from './services/pinresetOnline'
import { logoReady } from './logo'
import * as returns from './services/returns'
import * as stickers from './services/stickers'
import * as admin from './services/admin'
import * as reports from './services/reports'
import { exportExcel, exportPdf } from './reportExport'
import { listPrinters, printDayEnd, openDrawer, printAlteration, printReceipt, printStickers, testReceipt, testSticker } from './print'
import { restoreFromCloud, restoreFromFile, restoreListed } from './restore'
import * as stock from './services/stock'
import { pieceHistory } from './services/serials'

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

/**
 * One handler per renderer call. The renderer never touches SQLite or Node; it only
 * calls these. Errors thrown by services reach the UI as readable messages.
 * Add new domains (bills, ...) as more `h(...)` lines.
 */
/** The plan feature a call belongs to: the app refuses it when the shop's plan does not include it. */
const FEATURE_OF = (channel: string): string | null => (channel.startsWith('alt:') ? 'alterations' : null)

/** Open to everyone: the licence screens and the little the top bar needs. Every other call needs an activated, unexpired licence. */
const UNLICENSED_OK = (channel: string): boolean => channel.startsWith('licence:') || channel === 'app:info' || channel === 'app:logo' || channel === 'auth:logout' || channel === 'log:renderer' || channel === 'log:openFile'

function h<A extends unknown[], R>(channel: string, fn: (...a: A) => R | Promise<R>): void {
  ipcMain.handle(channel, async (_e, ...args): Promise<Result<R>> => {
    try {
      if (!UNLICENSED_OK(channel)) {
        licence.assertActivated()
        const need = FEATURE_OF(channel)
        if (need) licence.assertFeature(need)
      }
      return { ok: true, data: await fn(...(args as A)) }
    } catch (e) {
      // the services throw a plain Error with a sentence for the shop ("Enter a product name."): that goes to the screen as it is.
      // Anything else (a bug, the database) is written to the error log and the shop sees a short code instead of technical text.
      if (e instanceof Error && e.name === 'Error') return { ok: false, error: e.message }
      const { code } = logError('ipc', channel, e)
      return { ok: false, error: `Something went wrong. Please try again. If it keeps happening, tell MARS support the code ${code}.` }
    }
  })
}

export function registerIpc(): void {
  h('app:info', appInfo)
  h('log:renderer', (info: { where: string; message: string; stack?: string }) => {
    const e = new Error(String(info?.message ?? '').slice(0, 1000))
    e.stack = String(info?.stack ?? '').slice(0, 4000)
    return logError('renderer', String(info?.where ?? 'screen').slice(0, 80), e).code
  })
  h('log:summary', logSummary)
  h('log:openFolder', async () => { const f = logFolder(); if (f) await shell.openPath(f); return true })
  h('log:save', saveErrorReport)
  h('log:pickReport', pickErrorReport)
  h('log:readReport', readErrorReport)
  h('log:openFile', openLogFile) // double-click on a .marslog file in Explorer: the password is the only key
  h('app:logo', async () => { await logoReady(); return logoDataUri() })
  h('app:mySales', mySalesToday)
  h('app:tourDone', markTourDone)
  h('auth:staff', listActiveStaff)
  h('auth:login', login)
  h('licence:status', () => licence.licenceStatus())
  h('licence:request', licence.requestCode)
  h('licence:activateCode', licence.activateWithCode)
  h('licence:activateOnline', licence.activateOnline)
  h('licence:trialOtp', licence.trialSendOtp)
  h('licence:trialVerify', licence.trialVerify)
  h('licence:refresh', () => licence.refreshLicence(true))
  h('licence:deactivate', () => { licence.deactivateThisPc(); logout() })
  h('auth:logout', logout)
  h('auth:resetPin', resetPinByApprover)
  h('auth:resetOwnerPin', resetOwnerPin)
  h('auth:forgotPinStart', startOwnerReset)
  h('auth:forgotPinStatus', checkOwnerReset)
  h('auth:forgotPinResend', resendOwnerReset)

  h('cat:categories', cat.listCategories)
  h('cat:addCategory', cat.createCategory)
  h('cat:setCategoryIcon', cat.setCategoryIcon)
  h('cat:deleteProduct', cat.deleteProduct)
  h('cat:deleteCategory', cat.deleteCategory)
  h('cat:products', cat.listProducts)
  h('cat:product', cat.getProduct)
  h('cat:create', cat.createProduct)
  h('cat:update', cat.updateProduct)
  h('cat:prices', cat.updatePrices)
  h('cat:addVariants', cat.addVariants)
  h('cat:renamePart', cat.renameVariantPart)
  h('cat:removePart', cat.removeVariantPart)
  h('cat:removeItem', cat.removeVariantItem)
  h('cat:brandBarcode', cat.setBrandBarcode)
  h('cat:trackSerials', cat.setTrackSerials)
  h('cat:archive', cat.archiveProduct)
  h('cat:restore', cat.restoreProduct)

  h('cat:photos', cat.listProductPhotos)
  h('cat:setColourPhoto', cat.setColourPhoto)
  h('cat:removePhoto', cat.removeColourPhoto)
  h('cat:colourShades', cat.colourShades)
  h('cat:saveColourShade', cat.saveColourShade)
  h('photo:save', cat.savePhotoBytes)

  h('billing:context', billing.billingContext)
  h('billing:search', billing.sellableSearch)
  h('billing:archived', billing.archivedMatches)
  h('billing:scanPiece', billing.scanPiece)
  h('billing:scanBunch', billing.scanBunch)
  h('billing:pickPiece', billing.pickPiece)
  h('billing:variants', billing.sellableByIds)
  h('billing:photo', cat.variantPhoto)
  h('billing:openDay', billing.openDay)
  h('billing:create', (i: Parameters<typeof billing.createBill>[0]) => billing.createBill(i)) // one argument only: the internals parameter is for the main process
  h('billing:bill', billing.getBill)
  h('billing:hold', billing.holdBill)
  h('billing:held', billing.listHeld)
  h('billing:resume', billing.resumeHeld)
  h('alt:list', alterations.listAlterations)
  h('alt:counts', alterations.alterationCounts)
  h('alt:byBill', alterations.jobsByBill)
  h('alt:context', alterations.alterationContext)
  h('alt:customer', alterations.findAltCustomer)
  h('alt:customerSearch', alterations.searchAltCustomers)
  h('alt:garments', alterations.customerGarments)
  h('alt:create', alterations.createAlteration)
  h('alt:advance', alterations.advanceAlteration)
  h('alt:deliver', alterations.deliverAlteration)
  h('alt:saveTailor', alterations.saveTailor)
  h('alt:saveConfig', alterations.saveAlterationConfig)
  h('reports:get', reports.getReport)
  h('reports:exportExcel', exportExcel)
  h('reports:exportPdf', exportPdf)
  h('settings:get', admin.getAllSettings)
  h('settings:saveShop', admin.saveShop)
  h('settings:saveGst', admin.saveGst)
  h('settings:saveReceipt', admin.saveReceipt)
  h('settings:savePrinters', admin.savePrinters)
  h('settings:saveCoins', admin.saveCoins)
  h('settings:saveLowStock', admin.saveLowStock)
  h('settings:staff', admin.listStaffAdmin)
  h('settings:saveStaff', admin.saveStaff)
  h('settings:setPin', admin.setStaffPin)
  h('settings:roles', admin.listRoles)
  h('settings:saveRole', admin.saveRole)
  h('settings:deleteRole', admin.deleteRole)
  h('settings:backups', admin.backupInfo)
  h('settings:saveBackupFolder', admin.saveBackupFolder)
  h('settings:finishSetup', admin.finishSetup)
  h('settings:recoveryCode', createRecoveryCode)
  h('settings:backupNow', admin.backupNow)
  h('settings:deleteBackup', admin.deleteBackup)
  h('settings:backupCloud', cloudBackupNow)
  h('settings:cloudLatest', cloudLatest)
  h('settings:restoreCloud', restoreFromCloud)
  h('settings:restore', restoreListed)
  h('settings:restoreFromFile', restoreFromFile)
  h('print:receipt', printReceipt)
  h('print:alteration', printAlteration)
  h('print:testReceipt', testReceipt)
  h('print:testSticker', testSticker)
  h('print:openDrawer', openDrawer)
  h('stickers:context', stickers.stickerContext)
  h('stickers:items', stickers.stickerItems)
  h('stickers:lastPurchase', stickers.lastPurchaseItems)
  h('stickers:stock', stickers.stockItems)
  h('stickers:piece', stickers.pieceSticker)
  h('stickers:printers', listPrinters)
  h('stickers:savePrefs', stickers.saveStickerPrefs)
  h('stickers:print', printStickers)
  h('bills:list', bills.listBills)
  h('bills:detail', bills.billDetail)
  h('bills:collect', bills.collectDue)
  h('bills:cancel', bills.cancelBill)
  h('returns:find', returns.findBillsForReturn)
  h('returns:recent', returns.recentReturns)
  h('returns:bill', returns.getBillForReturn)
  h('returns:do', returns.doReturn)
  h('returns:creditNotes', returns.usableCreditNotes)
  h('day:summary', daySummary)
  h('day:addExpense', addExpense)
  h('day:close', closeDay)
  h('print:dayEnd', printDayEnd)

  h('customers:list', listCustomers)
  h('customers:get', getCustomer)
  h('customers:save', saveCustomer)
  h('customers:delete', deleteCustomer)
  h('customers:today', celebrationsToday)
  h('customer:find', findCustomerByMobile)
  h('customer:create', createCustomer)

  h('import:template', saveImportTemplate)
  h('import:choose', chooseImportFile)
  h('import:commit', commitImport)

  h('stock:search', stock.searchVariants)
  h('stock:scanPiece', stock.scanPiece)
  h('stock:levels', stock.stockLevels)
  h('stock:history', stock.stockHistory)
  h('stock:suppliers', stock.listSuppliers)
  h('stock:addSupplier', stock.createSupplier)
  h('stock:updateSupplier', stock.updateSupplier)
  h('stock:supplierBills', stock.supplierBills)
  h('stock:billImage', stock.billImage)
  h('stock:addBillFile', stock.addBillFile)
  h('stock:saveBill', stock.saveBillBytes)
  h('stock:openBill', async (purchaseId: string) => {
    const problem = await shell.openPath(stock.billFilePath(purchaseId)) // opens in the PC's own photo or PDF viewer
    if (problem) throw new Error('The bill could not be opened. Check that this PC has a viewer for it.')
  })
  h('stock:in', stock.stockIn)
  h('stock:recent', stock.recentPurchases)
  h('stock:draft', stock.savePurchaseDraft)
  h('stock:productPurchases', stock.productPurchases)
  h('stock:out', stock.stockOut)
  h('stock:adjust', stock.adjustStock)
  h('stock:moves', stock.recentMoves)
  h('count:get', stock.getOpenCount)
  h('count:start', stock.startCount)
  h('count:scan', stock.countScan)
  h('count:set', stock.countSet)
  h('count:discard', stock.discardCount)
  h('count:approve', stock.approveCount)
  h('app:approvers', listApprovers)
  h('serials:history', pieceHistory)
}
