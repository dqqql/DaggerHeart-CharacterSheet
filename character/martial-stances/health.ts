import type { SheetData } from '@/lib/sheet-data'
import { getDisplayedHpMax } from '@/lib/domain-card-derived-stats'

/** Independent of the lazy stance catalog so the last HP mark works on any page. */
export function allHpMarked(sheet: SheetData) {
  const max = getDisplayedHpMax(sheet)
  return Number.isInteger(max) && max > 0 && Array.isArray(sheet.hp) && sheet.hp.length >= max &&
    sheet.hp.slice(0, max).every(Boolean)
}

export function applyMartialStanceHealthInvariant(sheet: SheetData): SheetData {
  if (sheet.ruleSetId !== 'daggerheart' || !sheet.martialStances?.active || !allHpMarked(sheet)) return sheet
  return { ...sheet, martialStances: { ...sheet.martialStances, active: null } }
}
