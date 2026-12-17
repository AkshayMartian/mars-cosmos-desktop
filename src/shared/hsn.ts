/*
 * HSN code guessed from a category name, so the box fills in by itself while a new category is typed. It is only a
 * starting point: the shop can type over it, and the Categories screen already tells them to get their CA to confirm it.
 */
import { garmentFor } from './garments'

const HSN_BY_GARMENT: Record<string, string> = {
  tee: '6109', shirt: '6205', jeans: '6203', trouser: '6203', shorts: '6203', kurta: '6211',
  jacket: '6201', shoe: '6403', belt: '4203', wallet: '4202', watch: '9102', goggles: '9004'
}

/** Best guess of the HSN code from a category name ("T-Shirts" → 6109); '' when nothing matches. */
export const hsnFor = (name: string): string => HSN_BY_GARMENT[garmentFor(name)] ?? ''
