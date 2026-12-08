import { getDb } from '../db'

/**
 * What is still unpaid on a bill: its total less every payment on it. Only a completed sale can owe money.
 * `b` is the bills table in the query this is put into.
 */
export const DUE = "(CASE WHEN b.type='sale' AND b.status='completed' THEN b.grand-COALESCE((SELECT SUM(amount) FROM payments WHERE bill_id=b.id),0) ELSE 0 END)"

export const dueOf = (billId: string): number =>
  (getDb().prepare(`SELECT ${DUE} AS n FROM bills b WHERE b.id=?`).get(billId) as { n: number } | undefined)?.n ?? 0

export const customerDue = (customerId: string): number =>
  (getDb().prepare(`SELECT COALESCE(SUM(${DUE}),0) AS n FROM bills b WHERE b.customer_id=?`).get(customerId) as { n: number }).n
