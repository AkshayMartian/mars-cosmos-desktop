# Settings

## 1. Summary

- **What it does:** the owner's control panel in eight tabs: **Shop**, **GST**, **Receipt**, **Printers**, **Coins**, **Staff**, **Alterations** (tailors and rules) and **Backup**. Every change is written to the audit log.
- **Screens:** `Settings` (`src/renderer/screens/Settings.tsx`).
- **Who can use it:** Owner only.
- **Status:** **done** (2026-11-16). Receipts, tags, slips and stickers now print through the Windows printer driver (see Printers). Not included: the first-run setup wizard, a QR picture for the review link (the link is printed as text), raw cash-drawer commands (the drawer opens through the receipt printer driver), and the **Coins** module itself (its settings are saved but nothing earns or spends coins yet).
- **Code:** screen above · service `src/main/services/admin.ts` · shapes `src/shared/settings.ts` · tests `src/main/services/admin.test.ts`.

## 2. Screen controls

| Tab | Controls |
|---|---|
| Shop | *Shop name* (required), *Phone*, *Address*, *GSTIN* (15 characters, checked), *State*, **Save**. The shop name in the top bar updates at once |
| GST | Radio cards *Regular GST* / *Composition* / *Not registered*; saves when picked. New bills only |
| Receipt | *Footer line*, *Return policy text*, *Google review link*, *Return window (days)*, *Credit note valid (days)*, *Paper* 80 / 58 mm, **Save** |
| Printers | *Receipt printer*, *Sticker printer*, *Sticker size*, *Open cash drawer on cash payment*, **Save**, **Test receipt**, **Test sticker**, **Open drawer now**. Printer lists are the ones installed in Windows |
| Coins | *Coins on*, *1 coin for every ₹*, *1 coin is worth ₹*, *Expire after (months)*, *Max use per bill (%)*, **Save** |
| Staff | Table (name, role, max discount, commission, cancel, change price, status), **Edit**, **+ Add staff**. Dialog: name, role, max discount %, commission %, two permission ticks, Active, PIN for a new person, **Change PIN** when editing |
| Alterations | Tailor table with **Make inactive / active**, add-tailor form, *Rules* (*Default ready in (days)*, *GST on alteration charge %*, *Print tailor tag on*), **Save** |
| Backup | *Backup folder* + **Save folder**, last backup, copies kept (of 30), last cloud backup, **Back up now** (asks: **Save on this PC** or **Save to MARS cloud**), list of backup files each with **Restore** and **Delete** (asks first; deletes the file and removes it from the list), **Restore from backup file…** (choose a file, for example from a USB drive), **Restore from MARS cloud…** (shows the date and record count of the latest cloud copy, asks first), **Restore from MARS cloud…** (shows the latest cloud copy's date and record count, asks first). Restoring asks first, takes a safety copy, replaces the database, opens it again and reloads the window (log in again) |

## 3. Flows

Open → `window.api.settings.get()` → `settings:get` → `getAllSettings`. Each tab saves with its own call below. Staff and Backup load their own lists. The Alterations tab uses `window.api.alterations.context`, `saveTailor` and `saveConfig`; the sticker part of Printers uses `window.api.stickers.printers`, `context` and `savePrefs`.

## 4. APIs (all owner only; each returns the saved values)

- `settings:finishSetup` · `window.api.settings.finishSetup()`: marks the first-run wizard done (`settings.setup_done`). The wizard (`Setup.tsx`) shows right after the owner's first login while `app:info` says `setupDone:false`; a shop that already has a name, a bill or a product counts as set up. It reuses the Shop, GST and Printers tabs and can be skipped.

- `settings:get` · `window.api.settings.get()`: `{ shop, gst, receipt, printers, coins }`.
- `settings:saveShop` · `saveShop({ name, phone, address, gstin, state })`. Errors: "Type the shop name." · "The GSTIN is not valid…" · "The phone number is not valid."
  - The **shop name and phone also go to MARS** (MongoDB `shops.name` / `shops.contactNumber`, shown on the admin website): `POST /v1/shop/profile { key, machine, name, phone }` (`services/shopSync.ts`). Saving sets `shop_sync_pending`; it is sent at once and, if the PC is offline or not activated yet, again at the next start and every 6-hour licence check until the server has it. An empty phone leaves the MongoDB number as it is. The server writes `audit_log` `shop_profile_updated` with the old and new values. Saving never waits for the internet. 
- `settings:saveGst` · `saveGst('regular'|'composition'|'unregistered')`. Error: "Choose a GST type."
- `settings:saveReceipt` · `saveReceipt({ footer, policy, review, returnDays, creditNoteDays, width })`. Errors: return window 0-365, credit note 1-730, paper width, review link must start with http.
- `settings:savePrinters` · `savePrinters({ receipt, drawer })`.
- `settings:saveCoins` · `saveCoins({ on, per, value, expiryMonths, maxPct })`. Errors per field (whole number, worth more than ₹0, 1-60 months, 0-100%).
- `settings:saveLowStock` · `saveLowStock(n)`: owner only; the shop-wide "low stock at" number (whole number 1-20, setting `low_stock`, default 2). Every low / out-of-stock figure (Items, the alerts bell, Reports stock, Purchase) uses it instead of each size's own minimum. Returns the saved number; `getAll()` also returns it as `lowStock`. Error: "Low-stock alert must be a whole number from 1 to 20."
- `settings:staff` · `staff()`: every staff row including inactive.
- `settings:saveStaff` · `saveStaff({ id?, name, role, maxDiscountPct, commissionPct, canCancel, canChangePrice, active, pin? })`. Errors: "Name is required." · "PIN must be 4 digits." · "There is one owner…" · "You cannot make yourself inactive." The owner stays owner and active.
- `settings:roles` · `roles()`: Manager, Cashier, Store staff and the roles the owner made, with `base`, `menus`, `builtIn` and how many `people` have each. Owner only.
- `settings:saveRole` · `saveRole({ id?, name, menus })`: `id` may be `manager`, `cashier` or `store` to edit a built-in role. `menus` never includes Settings; `base` is the role itself for a built-in that still covers them, else the least of cashier, store, manager that has them all. People in the role move with it. Errors: "Role name is required." · "There is already a role called …" · "Tick at least one screen."
- `settings:deleteRole` · `deleteRole(id)`: refused for built-in roles and while anyone has the role.
- `settings:setPin` · `setPin(staffId, pin)`: any 4 digits; used as it is at the next login; lockout cleared.
- `settings:backups` · `backups()`: `{ folder, isDefault, copies, keep, list:[{file, at, sizeBytes}] }`.
- `settings:saveBackupFolder` · `saveBackupFolder(folder)`: empty means the default folder.
- `settings:backupNow` · `backupNow()`: runs a backup now (same as Day end's). Audit `backup`.
- **Online / offline mode:** chosen at onboarding in the admin portal ("Application mode"), stored as the shop's `mode` (`cloud` = online, `local` = offline) and carried in the licence. Offline shops (or a PC that is not activated) never see the cloud options: no "Last cloud backup", no "Restore from MARS cloud…", and **Back up now** saves on this PC straight away. `BackupInfo.cloudEnabled` drives the screen; the services refuse too ("This shop uses the offline mode…"), and so does the server.
- `settings:backupCloud` · `backupCloud()`: owner only, needs an activated PC and internet. Uploads every SQLite table to the MARS cloud (MongoDB) through the MARS server: `/v1/backup/cloud/start` (tables and row counts) → `/rows` (batches of 500) → `/finish`. The server stores each record in `pos_<table>` with the shop's `shopId` and `backupId`, checks every row arrived, then removes the shop's older copy (one complete copy per shop). Never sent: `staff.pin_hash`, settings `licence`, `recovery`, `cloud_backup`, and the `backups` table. Returns `{ at, records, tables }`, kept in setting `cloud_backup` (shown as "Last cloud backup"). Audit `cloud_backup` (on the PC and in MongoDB). Errors: "…not activated…" · "No internet connection…" · "Your plan keeps data on this PC only…" (plan mode `local`) · "Only N of M records arrived…".
- `settings:cloudLatest` · `cloudLatest()`: owner only. The newest complete cloud copy of this shop (`{ backupId, at, records, tables, schema }`) or null. Server: `POST /v1/backup/cloud/latest`.
- `settings:restoreCloud` · `restoreFromCloud()`: owner only. Downloads the latest cloud copy table by table (`POST /v1/backup/cloud/download`, 1000 rows a page; every count is checked), writes it into a copy of this database (current tables; columns the cloud copy lacks keep their default, unknown columns are ignored), then restores that file exactly like a backup file: safety copy first, today's PINs, recovery code, licence and setup/tour kept, window reloads. Staff only in the cloud get a random PIN they must change (the owner sets one in Settings → Staff). Errors: "There is no cloud backup for this shop yet…" · "…made by a newer version…" · "The cloud backup is incomplete…" · "No internet connection…".
- `settings:cloudLatest` · `cloudLatest()`: owner only. The newest complete cloud copy of this shop `{ backupId, at, records, tables, schema }`, or null when there is none (`/v1/backup/cloud/latest`).
- `settings:restoreCloud` · `restoreCloud()`: owner only, needs internet. Downloads the latest cloud copy table by table (`/v1/backup/cloud/download`, 1000 rows a page; every count must match), writes it into a fresh database file with this app's current tables (`VACUUM INTO` a copy, empty every table, insert the cloud rows; columns the cloud copy lacks keep their default, unknown columns are ignored; staff get today's PIN, or a random one they must change if they only exist in the cloud), then restores that file exactly like `settings:restore` (safety copy, today's PINs / recovery code / licence / setup kept, reopen, log out, reload). Errors: "There is no cloud backup for this shop yet…" · "…made by a newer version…" · "The cloud backup is incomplete…" · "No internet connection…".
- `settings:deleteBackup` · `deleteBackup(file)`: owner only. Deletes one backup in the list: the file (already gone is fine) and its row; returns the new `BackupInfo`. Audit `backup_delete`. Errors: "That backup is not in the list." · "Could not delete the file…"
- `settings:restore` · `restore(file)`: restores one of the files in the backup list. `settings:restoreFromFile` · `restoreFromFile()`: opens a file dialog and restores the chosen file (null when cancelled). Both check the file is a Mars Cosmos database (our tables, not from a newer app), take a safety backup, close the database, copy the file over it, open it again (older backups are brought up to the current schema), put back today's PINs, recovery code, licence and setup/tour flags (these are never restored), log everyone out and reload the window. Errors: "That backup is not in the list." · "This is not a Mars Cosmos backup file." · "This backup is from a newer version…" · "That is the database in use."
- Printing (used by the screens): `print:receipt` (bill id, duplicate flag: prints the receipt text at the paper width), `print:alteration` (job id, `tag` or `slip`), `print:testReceipt`, `print:testSticker`, `print:openDrawer` (a one-line job to the receipt printer; set the printer driver to open the drawer on a job). With no printer chosen the Windows print dialog opens. Errors: "Printing was cancelled." · "The printer did not accept the job…"

## 5. Database

No new table. Writes `settings` keys `shop` (name, phone, address, gstin, state), `gst_scheme`, `receipt` (footer, policy, returnDays, creditNoteDays, width, review; an older `shop` footer/policy is only a fallback), `printers` (receipt, drawer), `coins`, `backup_folder`; also `staff`, `audit_log` and `backups` through existing services.

## 6. Business rules

- Owner only; changes are audited (`settings_change`, `staff_save`, `pin_change`, `backup`).
- A new GST type affects **new** bills only. The return window and credit note days apply to new returns at once.
- New staff get any 4-digit PIN and sign in with it; no change is asked.
- There is one owner: the role cannot be given or taken here, and the owner cannot be made inactive.
- The backup folder should be a USB drive or second disk. Day end backs up there too; the newest 30 copies are kept.

## 7. Test cases

| Test | Expected result | Pass / fail | Date tested |
|---|---|---|---|
| Owner only | manager, cashier, store refused everywhere | pass | 2026-11-16 |
| Shop save, top bar, validation | saved; name, GSTIN, phone checked | pass | 2026-11-16 |
| GST type, receipt, printers, coins | saved and validated; Returns reads the window | pass | 2026-11-16 |
| Add staff, first login | goes straight in | pass | 2026-12-08 |
| Edit, deactivate, owner protected | owner stays owner and active | pass | 2026-11-16 |
| Owner sets a PIN | wrong length refused; login works | pass | 2026-12-08 |
| Backup folder and back up now | file written, listed | pass | 2026-11-16 |
| Receipt settings on the receipt | footer, policy, review link, 32 or 48 characters wide (58 / 80 mm) | pass | 2026-11-16 |
| Restore checks | real backup accepted; junk, missing and newer files refused | pass | 2026-11-16 |
| Real print (receipt, tag, sticker) and a real restore + restart | works on the shop PC | not tested | n/a |

## 8. Changelog

| Date | Change | Commit |
|---|---|---|
| 2026-11-13 | Placeholder note created | n/a (no git) |
| 2026-11-16 | Settings screen with eight tabs, owner-only service, tests | uncommitted |
| 2026-11-16 | Printing (receipt, tag, slip, test, drawer), receipt width and review link, restore from backup | uncommitted |
| 2026-11-16 | Light / dark theme button in the top bar: Auto (dark 7 pm to 7 am by the PC clock), Light, Dark. Saved on each PC (browser storage), not in the database | uncommitted |
| 2026-11-16 | First-run setup wizard for the owner (shop, GST, printers; skippable) and `settings:finishSetup` | uncommitted |
| 2026-11-16 | Found by running the app: the setup wizard vanished after step 1 (saving the shop name counted as set up); it now stays until Finish or Skip. Coins tab and Receipt tab wording corrected | uncommitted |
| 2026-11-17 | Staff: the "Can cancel bills without approval" option is removed (cancelling by a cashier always needs a manager PIN) | uncommitted |
| 2026-11-17 | Printers tab warns when the chosen receipt printer is not a real printer (OneNote, PDF, XPS, Fax): bills "print" there but nothing comes out of the roll printer | uncommitted |
| 2026-11-17 | Receipts, slips and day-end slips print in Arial Black, 11 pt on 80 mm paper and 9 pt on 58 mm (`src/shared/rollPrint.ts`). Columns are laid out by line shape because Arial Black is not fixed-width; long lines wrap | uncommitted |
| 2026-11-19 | **Bills print in JetBrains Mono (the on-screen receipt font), bold, sized like a thermal printer's Font A**: 48 characters on an 80 mm roll (72 mm printable, 7.09 pt) and 32 on a 58 mm roll (48 mm, 7.09 pt). It replaces the Arial Black layout of 2026-11-17 (`src/shared/rollPrint.ts`; the font file the app was built with is put inside the print page by `print.ts`). Slips and tags built for 36 columns are scaled up to fill the roll. | |
| 2026-12-08 | **Fix: the right-hand side of the printed bill (staff name, amounts) was cut off.** The page was as wide as the paper (80 mm / 58 mm), but the printer and its driver print only 72 mm / 48 mm. The page is now that printable width with 1 mm margins inside it | |
| 2026-12-14 | **Error log**: errors are written to day files on this PC, shown to the shop as a short code, saved as a report from Settings → Help, and (online shops only) uploaded to MARS | uncommitted |

## Forgot-PIN recovery code (Settings → Staff)
- `settings:recoveryCode` · `createRecoveryCode()`: **owner only**. Makes a 12-character code (`XXXX-XXXX-XXXX`, no 0/O/1/I), stores only its scrypt hash in setting `recovery`, returns the code **once**, and replaces any earlier code. Audit `settings_change` (`recovery_code`). The Staff tab shows "Code made / No code yet", and the owner sees a banner on every screen until a code exists (`app:info` → `recoveryCodeSet`).
- It is used on the login screen: Owner → *Forgot PIN?* (`auth:resetOwnerPin`, see [login-and-roles](../login-and-roles/login-and-roles.md)). One use uses the code up; make a new one afterwards.

## Error log (Settings → Help)
Errors are stored in locked files on this PC (not in the shop's database) and, for online shops, also in MongoDB (`app_errors`), where the admin portal shows the whole log of each shop (**App errors**, or **View error log** on a shop). Code: `src/main/errorLog.ts` (files), `src/main/logCrypt.ts` (the lock), `src/main/services/errorSync.ts` (upload).
- **Where:** `<app data>/logs/`, one file per run named by the time the app started (`20261214-153045.marslog`); every line in it is locked with a password (AES-256-GCM, password `MarsTechnolabs`, kept in the app: it stops casual reading, it is not a vault). Files older than 14 days are deleted at start; at most 5 entries of the same problem per run. `sent.json` remembers how far the upload has got. The `error_log` table (migration 17) is **no longer used**: at the next start whatever it held (and the first version's plain day files) moves into the files and the table is emptied. The table is not part of the cloud backup.
- **What is logged:** an IPC call that threw something other than a plain `Error` (a bug or a database error; the plain `Error("Enter a product name.")` sentences are not errors, they go to the screen as before) · `uncaughtException` / `unhandledRejection` in the main process · `render-process-gone` · anything a screen did not catch (`window.onerror`, `unhandledrejection`). The shop sees `Something went wrong. Please try again. If it keeps happening, tell MARS support the code E-4F2A.` and support finds the code in the log.
- **No personal data:** 10-digit numbers, e-mail addresses and the Windows user name are removed from messages and stacks (`scrub`).
- **Every activated shop, online or offline mode:** **whenever the PC is connected to the internet** (`net.isOnline()`) the entries not yet sent go to the MARS server (`POST /v1/errors/report`, with the licence key and PC id, 50 at a time; every entry is kept in `app_errors` and never deleted automatically): 10 seconds after a new error (several in a row go together), 20 seconds after the app starts, every 5 minutes while some are still waiting, and when a backup finishes (the daily one, at day end, *Back up now*, the cloud backup). No internet = they wait on the PC and go when it is back. An offline-mode shop's bills and customers still never leave its PC; only these notes (no customer or bill data) do. A PC that is not activated sends nothing. The owner can also save a report and send it.

### `window.api.log.renderer(info)` · `log:renderer`
- **Called from:** `main.tsx` (window `error` and `unhandledrejection`). **Roles:** anyone, also before activation. **Request:** `{ "where":"#billing","message":"x is undefined","stack":"…" }` · **Response:** the code, e.g. `"E-4F2A"`. Writes an entry (never fails).

### `window.api.log.summary()` · `log:summary`
- **Called from:** Settings → Help. **Response:** `{ "count":3,"last":"2026-12-14T09:30:00.000Z","folder":"C:\\…\\logs" }`.

### `window.api.log.openFolder()` · `log:openFolder`
- **Called from:** Settings → Help → Open the notes folder. **Response:** `true`; opens the log folder in Windows Explorer.

### `window.api.log.pickReport()` · `log:pickReport`
- **Called from:** Settings → Help → Open a report. **Roles:** owner, manager. Opens a file chooser for `.marslog` files · **Response:** the path, or `null` if cancelled.

### `window.api.log.readReport(path, password)` · `log:readReport`
- **Called from:** Settings → Help → Open a report, after the password is typed. **Roles:** owner, manager · **Response:** the report text; a wrong password gives "Wrong password, or this is not a MARS error report."

### `window.api.log.openFile(path, password)` · `log:openFile`
- **Called from:** the small viewer window a double-click on a `.marslog` file opens (the installer registers the file type; `src/main/index.ts` starts only that window when the app is launched with such a file: no shop login, no database, its own profile folder, so it runs next to an open shop window). **Roles:** none, the password is the only key · **Response:** the log as text (a run file's entries, or a saved report); a wrong password gives "Wrong password, or this is not a MARS error report."

### `window.api.log.save()` · `log:save`
- **Called from:** Settings → Help → Save error report. **Roles:** owner, manager. Asks where to save at that moment: a locked `.marslog` file named with the date and time (`mars-error-report-20261214-153045.marslog`), which needs the support password to open · **Response:** `null` if cancelled, else the path. The file has a header (version, Windows, licence) and every entry.

## 2026-12-21: fixed appearance

The Appearance tab and the "Switch look" / "Liquid Glass" user-menu items are removed. Every PC uses the Deep Blue Pro look with the orange accent (`src/renderer/appearance.tsx`); earlier choices saved on a PC are ignored. Settings opens on Shop.

## 2026-12-21: where it opens from

Settings has no side-menu entry: it opens from the user menu (the name at the top right), shown to people whose role has Settings.
