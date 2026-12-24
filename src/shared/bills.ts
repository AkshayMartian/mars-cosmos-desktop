import type { BillDto } from './billing'
import type { Paise } from './money'
import type { ApprovalInput } from './stockops'

/** Data shapes for the Bills screen. Money is paise. */

export type BillPeriod = 'today' | '7' | 'all'
/** Bills screen status filter: paid = completed sales with nothing due, unpaid = sales with money still to collect, cancelled = cancelled sales, return = return bills */
export type BillStatusFilter = 'all' | 'paid' | 'unpaid' | 'cancelled' | 'return'

export interface BillListRow {
  id: string
  no: string
  type: 'sale' | 'return'
  status: 'completed' | 'cancelled'
  at: string
  customerName: string | null
  grand: Paise
  /** still to be collected (0 when fully paid) */
  due: Paise
  /** payment modes used, e.g. ['cash','upi'] */
  modes: string[]
  /** pieces on the bill */
  items: number
}

export interface BillDetail {
  bill: BillDto
  cancelReason: string | null
  cancelledBy: string | null
  /** true when this bill can be cancelled right now */
  cancellable: boolean
  /** why it cannot be cancelled (shown as a hint); null when it can */
  cancelHint: string | null
  /** true when the person using the screen needs a manager's PIN to cancel */
  needsApproval: boolean
  /** owner only: the serial numbers sold on each line (same order as bill.lines); `back` = that piece is no longer with the customer on this bill */
  lineSerials?: { serial: string; back: boolean }[][]
}

/** Money received later on an unpaid bill. */
export interface CollectInput {
  billId: string
  mode: 'cash' | 'upi' | 'card'
  amount: Paise
}

export interface CancelInput {
  billId: string
  reason: string
  approval?: ApprovalInput
}
