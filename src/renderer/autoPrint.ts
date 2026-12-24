/** This PC's choice: send the receipt to the printer as soon as a bill is saved (the printer belongs to the PC, so it is kept here). */
export const AUTO_PRINT_KEY = 'mars.autoPrint'
export const autoPrintOn = (): boolean => localStorage.getItem(AUTO_PRINT_KEY) === '1'
