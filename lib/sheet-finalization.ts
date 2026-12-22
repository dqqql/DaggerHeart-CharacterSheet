import {
  calculateCombatBreakdowns,
  getDisplayedHpMax,
  getDisplayedStressMax,
  COMBAT_STAT_FIELDS,
} from "@/lib/domain-card-derived-stats"
import { parseToNumber } from "@/lib/number-utils"
import { getRuleSetModule } from "@/lib/rulesets/registry"
import type { AttributeValue, SheetData } from "@/lib/sheet-data"

const SPELLCASTING_ATTRIBUTE_MAP: Record<string, keyof SheetData> = {
  敏捷: "agility",
  力量: "strength",
  灵巧: "finesse",
  本能: "instinct",
  风度: "presence",
  知识: "knowledge",
}

export type DerivedCombatField =
  | "evasion"
  | "armorValue"
  | "minorThreshold"
  | "majorThreshold"

export function syncSubclassSpellcasting(
  newData: SheetData,
  oldData: SheetData,
): SheetData {
  const oldSubclassCard = oldData.cards?.[1]
  const newSubclassCard = newData.cards?.[1]
  const oldSpellcastingAttr = oldSubclassCard?.cardSelectDisplay?.item3
  const newSpellcastingAttr = newSubclassCard?.cardSelectDisplay?.item3

  if (oldSpellcastingAttr === newSpellcastingAttr) {
    return newData
  }

  const result = { ...newData }

  if (oldSpellcastingAttr && Object.hasOwn(SPELLCASTING_ATTRIBUTE_MAP, oldSpellcastingAttr)) {
    const oldAttrKey = SPELLCASTING_ATTRIBUTE_MAP[oldSpellcastingAttr]
    const oldAttr = result[oldAttrKey] as AttributeValue
    if (oldAttr && typeof oldAttr === "object" && "spellcasting" in oldAttr) {
      ;(result[oldAttrKey] as AttributeValue) = { ...oldAttr, spellcasting: false }
    }
  }

  if (newSpellcastingAttr && Object.hasOwn(SPELLCASTING_ATTRIBUTE_MAP, newSpellcastingAttr)) {
    const newAttrKey = SPELLCASTING_ATTRIBUTE_MAP[newSpellcastingAttr]
    const newAttr = result[newAttrKey] as AttributeValue
    if (newAttr && typeof newAttr === "object") {
      ;(result[newAttrKey] as AttributeValue) = { ...newAttr, spellcasting: true }
    }
  }

  return result
}

export function getExplicitlyClearedDerivedFields(
  updates: Partial<SheetData>,
): Set<DerivedCombatField> {
  const clearedFields = new Set<DerivedCombatField>()

  if (updates.evasion === "" && !updates.evasionManualModifier?.trim()) {
    clearedFields.add("evasion")
  }

  if (updates.armorValue === "" && !updates.armorValueManualModifier?.trim()) {
    clearedFields.add("armorValue")
  }

  if (updates.minorThreshold === "" && !updates.minorThresholdManualModifier?.trim()) {
    clearedFields.add("minorThreshold")
  }

  if (updates.majorThreshold === "" && !updates.majorThresholdManualModifier?.trim()) {
    clearedFields.add("majorThreshold")
  }

  return clearedFields
}

export function equalSheetValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return false
  } else if (Object.getPrototypeOf(left) !== Object.prototype || Object.getPrototypeOf(right) !== Object.prototype) {
    return false
  }

  const leftEntries = Object.entries(left)
  return leftEntries.length === Object.keys(right).length && leftEntries.every(
    ([key, value]) => Object.hasOwn(right, key) && equalSheetValue(value, (right as Record<string, unknown>)[key]),
  )
}

function reuseUnchangedNormalizedFields(normalized: SheetData, before: SheetData, previous: SheetData): SheetData {
  if (normalized === before) return normalized

  // Ruleset automation may rebuild equipment and cards with the same values.
  // Share their original references so independent section selectors stay stable.
  const result = { ...normalized }
  for (const key of Object.keys(normalized) as (keyof SheetData)[]) {
    if (normalized[key] !== before[key] && equalSheetValue(normalized[key], previous[key])) {
      Object.assign(result, { [key]: previous[key] })
    }
  }
  return result
}

// The edit path runs after initialization. Replacement still normalizes the entire sheet.
const FINALIZATION_FIELDS = new Set<keyof SheetData>([
  ...COMBAT_STAT_FIELDS,
  "evasion", "armorValue", "armorMax", "minorThreshold", "majorThreshold",
  "armorBonus", "hpMax", "stressMax",
  "profession", "professionRef", "subclass", "subclassRef",
  "ancestry1", "ancestry1Ref", "ancestry2", "ancestry2Ref", "mixedAncestryEnabled",
  "community", "communityRef", "multiclassSelection", "rulesetAutomationVersions",
])

export function finalizeSheetEdit(
  updates: Partial<SheetData>,
  oldData: SheetData,
  explicitlyClearedFields: Set<DerivedCombatField>,
): SheetData {
  const nextData = { ...oldData, ...updates }
  return explicitlyClearedFields.size > 0
    || (Object.keys(updates) as (keyof SheetData)[]).some(key => {
      // Attribute checkboxes and spellcasting flags do not affect combat totals.
      if (key === "agility" || key === "strength") return updates[key]?.value !== oldData[key]?.value
      return FINALIZATION_FIELDS.has(key)
    })
    ? finalizeSheetData(nextData, oldData, explicitlyClearedFields)
    : nextData
}

let cachedCombat: { data: SheetData; breakdowns: ReturnType<typeof calculateCombatBreakdowns> } | undefined

export function getSheetCombatBreakdowns(data: SheetData) {
  const previous = cachedCombat
  if (previous?.data === data) return previous.breakdowns

  const breakdowns = previous && COMBAT_STAT_FIELDS.every(key => {
    if (key === "agility" || key === "strength") return data[key]?.value === previous.data[key]?.value
    return Object.is(data[key], previous.data[key])
  })
    ? previous.breakdowns
    : calculateCombatBreakdowns(data)

  cachedCombat = { data, breakdowns }
  return breakdowns
}

export function syncDerivedCombatStats(
  data: SheetData,
  explicitlyClearedFields: Set<DerivedCombatField> = new Set(),
): SheetData {
  const nextData = { ...data }

  const breakdowns = getSheetCombatBreakdowns(data)
  nextData.evasion = explicitlyClearedFields.has("evasion") ? "" : breakdowns.evasion.display

  nextData.armorValue = explicitlyClearedFields.has("armorValue")
    ? ""
    : breakdowns.armor.display
  nextData.armorMax = explicitlyClearedFields.has("armorValue")
    ? parseToNumber(data.armorValue ?? "", 0)
    : parseToNumber(breakdowns.armor.display, 0)

  for (const field of ["minorThreshold", "majorThreshold"] as const) {
    const current = field === "minorThreshold" ? breakdowns.thresholds.minor : breakdowns.thresholds.major
    // Keep raw historical thresholds without a known source. Do not retain a
    // calculated number when its last source (including bare bones) is removed.
    nextData[field] = explicitlyClearedFields.has(field) ? ""
      : current.total !== null || data.armorThreshold ? current.display : data[field]
  }
  if (data.ruleSetId === "daggerheart") {
    const caps = {
      hp: data.hp?.includes(true) ? getDisplayedHpMax(nextData) : 0,
      stress: data.stress?.includes(true) ? getDisplayedStressMax(nextData) : 0,
      armorBoxes: nextData.armorMax ?? 0,
    }
    for (const key of ["hp", "stress", "armorBoxes"] as const) {
      const marks = data[key]
      const cap = Math.max(0, caps[key])
      if (marks && marks.lastIndexOf(true) >= cap) {
        const used = Math.min(cap, marks.filter(Boolean).length)
        nextData[key] = marks.map((_, i) => i < used)
      }
    }
  }

  return nextData
}

export function finalizeSheetData(
  newData: SheetData,
  oldData: SheetData,
  explicitlyClearedFields = new Set<DerivedCombatField>(),
): SheetData {
  const withSubclass = syncSubclassSpellcasting(newData, oldData)
  const withRuleSet = getRuleSetModule(withSubclass.ruleSetId).normalizeSheetData(withSubclass)
  const normalized = reuseUnchangedNormalizedFields(withRuleSet, withSubclass, oldData)
  const result = syncDerivedCombatStats(normalized, explicitlyClearedFields)
  if (oldData !== newData && !normalized.armorThreshold && normalized.ruleSetId === "daggerheart"
    && (oldData.minorThreshold || oldData.majorThreshold)) {
    const previous = getSheetCombatBreakdowns(oldData).thresholds
    const current = getSheetCombatBreakdowns(normalized).thresholds
    if (previous.minor.total !== null && current.minor.total === null && oldData.minorThreshold === normalized.minorThreshold) result.minorThreshold = ""
    if (previous.major.total !== null && current.major.total === null && oldData.majorThreshold === normalized.majorThreshold) result.majorThreshold = ""
  }
  return result
}
