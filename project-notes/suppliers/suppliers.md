# Suppliers

## 1. Summary

- **What it does:** shows each supplier's saved details and every bill bought from them: date, bill number, pieces, amount, the items on it and the uploaded bill file. Suppliers can be added and edited here.
- **Screen:** `Suppliers` (`src/renderer/screens/Suppliers.tsx`), menu item **Suppliers**.
- **Who can use it:** Owner, Manager, Store staff. (Cashier: no.) Amounts and cost prices are shown to Owner and Manager only.
- **Status:** **done** (2026-12-08). Not included: supplier payments or balance due, deleting a supplier.
- **Code:** screen above · dialog `src/renderer/screens/SupplierModal.tsx` · details card `src/renderer/components/SupplierDetails.tsx` · service `src/main/services/stock.ts` (`listSuppliers`, `createSupplier`, `updateSupplier`, `supplierBills`, `billFilePath`) · shapes `src/shared/catalogue.ts` · tests `src/main/services/services.test.ts`.

## 2. Screen controls

| Control | Type | What it does |
|---|---|---|
| *Search* | text | Filters by name, mobile, GSTIN or address |
| **Add** | button | *Add supplier* dialog |
| Supplier row | button | Shows that supplier (the first opens by itself) |
| **Edit** | button | *Edit supplier* dialog: name, mobile, GSTIN, address |
| **Stock in** | button | Opens [Stock in](../stock-in/stock-in.md) |
| **Items** / **Hide items** | button | Shows the items of that bill |
| *Bill image* | picture | Small picture of the uploaded bill photo; click for the full image (**Replace**, **Open in photo viewer**). A PDF shows as a **PDF** box that opens it, with **Replace** on the row |
| **Upload bill** | button | On a bill with no file: add a photo or PDF later |

## 3. Calls

### `window.api.stock.suppliers()` · `stock:suppliers`
The list. See [Stock in](../stock-in/stock-in.md).

### `window.api.stock.updateSupplier(id, input)` · `stock:updateSupplier`
- **Roles:** owner, manager, store. Input and checks are the same as `stock:addSupplier`.
- **Errors:** `Enter the supplier name.` · `GSTIN must be 15 letters and numbers.` · `Supplier not found.` · role error.
- **Tables written:** `suppliers`, `audit_log` (`supplier_update`).

### `window.api.stock.supplierBills(supplierId)` · `stock:supplierBills`
- **Roles:** owner, manager, store. For store staff `total` and `cost` are `null`.
- **Response:** `[{ "purchaseId":"7a30…","billNo":"ST/2190","billDate":"2026-11-12","at":"2026-11-12T11:30:00.000Z","qty":12,"total":960000,"hasBill":true,"lines":[{ "label":"Check Shirt · Blue · M","qty":6,"cost":80000 }] }]`, newest bill date first.
- **Tables read:** `purchases`, `purchase_lines`, `variants`, `products`.

### `window.api.stock.billImage(purchaseId)` · `stock:billImage`
- **Roles:** owner, manager, store. Returns the photo as a `data:image/jpeg` address, or `null` (PDF, no file, or file not on this PC).

### `window.api.stock.addBillFile(purchaseId, file)` · `stock:addBillFile`
- **Roles:** owner, manager, store. `file` comes from `stock:saveBill`. Adds or replaces the bill of a saved stock-in; writes `purchases.bill_file` and `audit_log` (`supplier_bill_file`).
- **Errors:** `That purchase was not found.` · role error.

### `window.api.stock.openBill(purchaseId)` · `stock:openBill`
Opens the bill file. See [Stock in](../stock-in/stock-in.md).

## 4. Tests

| Test | Checks |
|---|---|
| a supplier shows only their own bills… | Own bills only, order, items, money hidden from store staff, cashier refused |
| a bill file can be added to an old stock-in… | Add, show, replace with PDF, old file removed, cashier refused |
| a saved supplier can be changed… | Edit saves and validates; unknown id and cashier refused |

## 2026-12-21: where it opens from

Suppliers has no side-menu entry for anyone who has Stock: it opens from the button on Stock. A custom role without Stock still sees it in the menu.
