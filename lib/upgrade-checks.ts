import type { SheetData } from "./sheet-data"

/** Legacy row marks belong to the first repeat only. Paired boxes share a row key. */
export function upgradeChecked(sheet: SheetData, key: string, row: number): boolean {
  const marks = sheet.checkedUpgrades
  const exact = marks?.[key]?.[row]
  if (exact != null) return exact
  if (sheet.ruleSetId === "rhodes-island") return false

  const [tier, option, slot] = key.split("-")
  if (option !== String(row) || (slot !== undefined && slot !== "0")) return false
  return marks?.[`${tier}-${row}`]?.[row] ?? marks?.[tier]?.[row] ?? false
}
