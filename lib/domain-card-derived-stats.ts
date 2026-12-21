import { totalUpgrade } from "./growth-data"
import { getBoneBonus } from "./bone-bonus"
import { normalizeRuleSetId, type SheetData } from "@/lib/sheet-data"
import { safeEvaluateExpression } from "@/lib/number-utils"
import {
  aggregatePresetEquipmentEffects,
  getProfessionBaseEvasion,
  inferArmorSelection,
  type DerivedStatBreakdown,
  type DerivedStatSourceLine,
} from "@/lib/preset-equipment"
import { getRuleSetModule } from "@/lib/rulesets/registry"

export interface DamageThresholdBreakdown {
  minor: DerivedStatBreakdown
  major: DerivedStatBreakdown
}

export interface ResourceMaxBreakdown {
  total: number
  automationBonus: number
  display: string
  sources: DerivedStatSourceLine[]
}

export const DOMAIN_CARD_AUTOMATION_IDS = {
  boneTouched: "bone-touched",
  vitality: "vitality",
  masterOfTheCraft: "master-of-the-craft",
} as const

const DOMAIN_CARD_IDS = {
  untouchable: "untouchable",
  bareBones: "bare-bones",
  fortifiedArmor: "fortified-armor",
  vitality: "vitality",
  bladeTouched: "blade-touched",
  splendorTouched: "splendor-touched",
  armorer: "armorer",
  riseUp: "rise-up",
  valorTouched: "valor-touched",
} as const

const DOMAIN_CARD_LABELS = {
  untouchable: "不可侵犯",
  bareBones: "铁骨铮铮",
  fortifiedArmor: "强化护甲",
  vitality: "蓬勃生命",
  bladeTouched: "利刃恩泽",
  splendorTouched: "辉耀恩泽",
  armorer: "护甲大师",
  riseUp: "泰然自若",
  valorTouched: "勇气恩泽",
} as const

const CHARACTER_CARD_IDS = {
  galapaShell: "Galapa-Shell",
  giantEndurance: "Giant-Endurance",
  humanHighStamina: "Human-HighStamina",
  simiahNimble: "Simiah-Nimble",
  stalwartFoundation: "Stalwart-Foundation",
  stalwartSpecialization: "Stalwart-Specialization",
  stalwartMastery: "Stalwart-Mastery",
  vengeanceFoundation: "Vengeance-Foundation",
  nightwalkerMastery: "Nightwalker-Mastery",
  wingedSentinelMastery: "Winged-Sentinel-Mastery",
  schoolOfWarFoundation: "School-of-War-Foundation",
} as const

const CHARACTER_CARD_LABELS = {
  galapaShell: "龟甲",
  giantEndurance: "坚韧",
  humanHighStamina: "精力充沛",
  simiahNimble: "灵活",
  stalwartFoundation: "坚毅铁卫基石",
  stalwartSpecialization: "坚毅铁卫专精",
  stalwartMastery: "坚毅铁卫大师",
  vengeanceFoundation: "复仇战卫基石",
  nightwalkerMastery: "黑夜行者大师",
  wingedSentinelMastery: "翔翼哨兵大师",
  schoolOfWarFoundation: "战争学派基石",
} as const

const BARE_BONES_THRESHOLDS: Record<number, { minor: number; major: number }> = {
  1: { minor: 9, major: 19 },
  2: { minor: 11, major: 24 },
  3: { minor: 13, major: 31 },
  4: { minor: 15, major: 38 },
}

const RULESET_STAT_FIELDS = [
  "subclassRef", "branchUpgradeCount", "level", "selectedModule", "cards", "growth", "domainCardAutomation",
] as const satisfies readonly (keyof SheetData)[]

export const EQUIPMENT_STAT_FIELDS = [
  "ruleSetId", "armorName", "armorBaseScore", "armorThreshold", "armorSelection", "armorFeature",
  "primaryWeaponName", "primaryWeaponTrait", "primaryWeaponDamage", "primaryWeaponFeature", "primaryWeaponSelection",
  "secondaryWeaponName", "secondaryWeaponTrait", "secondaryWeaponDamage", "secondaryWeaponFeature", "secondaryWeaponSelection",
] as const satisfies readonly (keyof SheetData)[]

export const COMBAT_STAT_FIELDS = [
  ...EQUIPMENT_STAT_FIELDS,
  ...RULESET_STAT_FIELDS,
  "agility", "strength", "proficiency",
  "evasionManualModifier", "armorValueManualModifier", "minorThresholdManualModifier", "majorThresholdManualModifier",
] as const satisfies readonly (keyof SheetData)[]

type RuleSetDerivedStatsInput = Partial<Pick<SheetData, "ruleSetId" | (typeof RULESET_STAT_FIELDS)[number]>>
type CombatContextInput = Omit<Pick<SheetData, (typeof EQUIPMENT_STAT_FIELDS)[number]>, "ruleSetId">
  & RuleSetDerivedStatsInput
type EvasionInput = CombatContextInput & Pick<SheetData, "cards" | "evasion" | "evasionManualModifier" | "agility">
type ArmorInput = CombatContextInput & Pick<SheetData, "cards" | "armorValue" | "armorValueManualModifier" | "strength">
type ThresholdInput = CombatContextInput & Pick<SheetData,
  "cards" | "level" | "proficiency" | "strength" | "minorThreshold" | "majorThreshold"
  | "minorThresholdManualModifier" | "majorThresholdManualModifier" | "domainCardAutomation"
>

function getRuleSetDerivedStatSources(data: RuleSetDerivedStatsInput) {
  const ruleSetId = normalizeRuleSetId(data.ruleSetId)
  return getRuleSetModule(ruleSetId).getDerivedStatSources({
    ...data,
    ruleSetId,
  } as SheetData)
}

function createCombatContext(data: CombatContextInput) {
  const cardIds = new Set<string>()
  const domainCardIds = new Set<string>()
  const domainCounts = new Map<string, number>()
  for (const card of data.cards ?? []) {
    if (!card?.id) continue
    cardIds.add(card.id)
    if (card.type === "domain" && card.name) {
      domainCardIds.add(card.id)
      domainCounts.set(card.class, (domainCounts.get(card.class) ?? 0) + 1)
    }
  }

  return {
    equipment: aggregatePresetEquipmentEffects(data),
    ruleSources: getRuleSetDerivedStatSources(data),
    // A legacy unarmored sheet can retain thresholds without an equipped item.
    wearingArmor: inferArmorSelection(data).mode === "preset"
      || (data.ruleSetId !== "rhodes-island" && !!(data.armorName || data.armorBaseScore || data.armorFeature
        || (data.armorSelection?.mode === "custom" && data.armorThreshold?.trim()))),
    cardIds,
    domainCardIds,
    domainCounts,
  }
}

const CONTEXT_FIELDS = [...EQUIPMENT_STAT_FIELDS, ...RULESET_STAT_FIELDS] as const
let cachedContext: { data: CombatContextInput; result: ReturnType<typeof createCombatContext> } | undefined

function getCombatContext(data: CombatContextInput) {
  const previous = cachedContext
  if (previous && CONTEXT_FIELDS.every(key => Object.is(data[key], previous.data[key]))) {
    return previous.result
  }

  const result = createCombatContext(data)
  cachedContext = { data, result }
  return result
}

export function calculateCombatBreakdowns(data: EvasionInput & ArmorInput & ThresholdInput) {
  const context = getCombatContext(data)
  let thresholds: DamageThresholdBreakdown | undefined
  return {
    evasion: calculateEvasionBreakdown(data, context),
    armor: calculateArmorValueBreakdown(data, context),
    get thresholds() {
      return thresholds ??= calculateDamageThresholdBreakdown(data, context)
    },
  }
}

type HpMaxInput = Pick<SheetData, "cards" | "hpMax"> & RuleSetDerivedStatsInput
type StressMaxInput = Pick<SheetData, "cards" | "stressMax"> & RuleSetDerivedStatsInput

export function calculateEvasionBreakdown(data: EvasionInput, context = getCombatContext(data)): DerivedStatBreakdown {
  const { equipment, ruleSources, cardIds, domainCardIds } = context
  const professionBase = getProfessionBaseEvasion(data)
  const manualModifier = parseModifier(data.evasionManualModifier)
  const automatedSources: DerivedStatSourceLine[] = []

  const sources: DerivedStatSourceLine[] = []
  if (professionBase !== null) {
    sources.push({ label: "职业基础闪避", value: professionBase })
  }

  for (const source of equipment.sources) {
    if (source.effects.evasion) {
      sources.push({ label: source.label, value: source.effects.evasion })
    }
  }

  const upgrade = totalUpgrade(data.growth, "evasion")
  if (upgrade) automatedSources.push({ label: "升级选项", value: upgrade })

  if (domainCardIds.has(DOMAIN_CARD_IDS.untouchable)) {
    const agilityValue = getDisplayedAttributeValueNumber(data.agility, equipment.attributes.agility + getBoneBonus(data))
    const untouchableBonus = Math.ceil(agilityValue / 2)
    if (untouchableBonus !== 0) {
      automatedSources.push({ label: DOMAIN_CARD_LABELS.untouchable, value: untouchableBonus })
    }
  }

  if (cardIds.has(CHARACTER_CARD_IDS.simiahNimble)) {
    automatedSources.push({ label: CHARACTER_CARD_LABELS.simiahNimble, value: 1 })
  }

  if (cardIds.has(CHARACTER_CARD_IDS.nightwalkerMastery)) {
    automatedSources.push({ label: CHARACTER_CARD_LABELS.nightwalkerMastery, value: 1 })
  }

  automatedSources.push(...ruleSources.evasion)
  sources.push(...automatedSources)

  if (manualModifier !== 0) {
    sources.push({ label: "手动修正", value: manualModifier })
  }

  const automatedTotal = sumSources(automatedSources)
  const hasAnySource =
    professionBase !== null ||
    equipment.evasion !== 0 ||
    automatedTotal !== 0 ||
    hasNumericInput(data.evasionManualModifier)
  const total = hasAnySource ? (professionBase || 0) + equipment.evasion + automatedTotal + manualModifier : null

  return {
    total,
    display: total === null ? "" : String(total),
    sources,
  }
}

export function calculateArmorValueBreakdown(data: ArmorInput, context = getCombatContext(data)): DerivedStatBreakdown {
  const { equipment, ruleSources, wearingArmor, domainCardIds, domainCounts } = context
  const bareBonesActive = domainCardIds.has(DOMAIN_CARD_IDS.bareBones) && !wearingArmor
  const armorBase = bareBonesActive
    ? 3 + getDisplayedAttributeValueNumber(data.strength, equipment.attributes.strength)
    : hasNumericInput(data.armorBaseScore)
      ? safeEvaluateExpression(data.armorBaseScore || "0")
      : null
  const manualModifier = parseModifier(data.armorValueManualModifier)
  const automatedSources: DerivedStatSourceLine[] = []

  const sources: DerivedStatSourceLine[] = []
  if (armorBase !== null) {
    sources.push({ label: bareBonesActive ? DOMAIN_CARD_LABELS.bareBones : "基础护甲值", value: armorBase })
  }

  for (const source of equipment.sources) {
    if (source.effects.armorValue) {
      sources.push({ label: source.label, value: source.effects.armorValue })
    }
  }

  if (wearingArmor && domainCardIds.has(DOMAIN_CARD_IDS.armorer)) {
    automatedSources.push({ label: DOMAIN_CARD_LABELS.armorer, value: 1 })
  }

  if ((domainCounts.get("勇气") ?? 0) >= 4 && domainCardIds.has(DOMAIN_CARD_IDS.valorTouched)) {
    automatedSources.push({ label: DOMAIN_CARD_LABELS.valorTouched, value: 1 })
  }

  automatedSources.push(...ruleSources.armorValue)
  sources.push(...automatedSources)

  if (manualModifier !== 0) {
    sources.push({ label: "手动修正", value: manualModifier })
  }

  const automatedTotal = sumSources(automatedSources)
  const hasAnySource =
    armorBase !== null ||
    equipment.armorValue !== 0 ||
    automatedTotal !== 0 ||
    hasNumericInput(data.armorValueManualModifier)
  const total = hasAnySource ? (armorBase || 0) + equipment.armorValue + automatedTotal + manualModifier : null

  return {
    total,
    display: total === null ? "" : String(total),
    sources,
  }
}

export function calculateDamageThresholdBreakdown(data: ThresholdInput, combat = getCombatContext(data)): DamageThresholdBreakdown {
  const context = getDamageThresholdContext(data, combat)
  const minorManualModifier = parseModifier(data.minorThresholdManualModifier)
  const majorManualModifier = parseModifier(data.majorThresholdManualModifier)

  const minorSources = [...context.minorBaseSources, ...context.minorBonusSources]
  const majorSources = [...context.majorBaseSources, ...context.majorBonusSources]

  if (minorManualModifier !== 0) {
    minorSources.push({ label: "手动修正", value: minorManualModifier })
  }

  if (majorManualModifier !== 0) {
    majorSources.push({ label: "手动修正", value: majorManualModifier })
  }

  const minorBonus = sumSources(context.minorBonusSources)
  const majorBonus = sumSources(context.majorBonusSources)
  const minorHasAnySource =
    context.minorBase !== null ||
    minorBonus !== 0 ||
    hasNumericInput(data.minorThresholdManualModifier)
  const majorHasAnySource =
    context.majorBase !== null ||
    majorBonus !== 0 ||
    hasNumericInput(data.majorThresholdManualModifier)

  const minorTotal = minorHasAnySource ? (context.minorBase || 0) + minorBonus + minorManualModifier : null
  const majorTotal = majorHasAnySource ? (context.majorBase || 0) + majorBonus + majorManualModifier : null

  return {
    minor: {
      total: minorTotal,
      display: minorTotal === null ? "" : String(minorTotal),
      sources: minorSources,
    },
    major: {
      total: majorTotal,
      display: majorTotal === null ? "" : String(majorTotal),
      sources: majorSources,
    },
  }
}

function resourceMaxBreakdown(
  ruleSetId: SheetData["ruleSetId"] | undefined,
  base: DerivedStatSourceLine,
  automation: DerivedStatSourceLine[],
): ResourceMaxBreakdown {
  const automationBonus = sumSources(automation)
  const raw = base.value + automationBonus
  const total = normalizeRuleSetId(ruleSetId) === "daggerheart" ? Math.min(18, raw) : raw
  const sources = [base, ...automation]
  if (total < raw) sources.push({ label: "最终上限修正", value: total - raw })
  return { total, display: String(total), automationBonus, sources }
}

function resourceStoredBase(current: ResourceMaxBreakdown, displayedValue: number) {
  // A capped total has several possible bases. Re-entering it must preserve
  // the original base, including any growth hidden by a temporary bonus.
  if (displayedValue === current.total) return current.sources[0].value
  return Math.max(0, displayedValue - current.automationBonus)
}

export function calculateHpMaxBreakdown(data: HpMaxInput): ResourceMaxBreakdown {
  const storedBase = typeof data.hpMax === "number" ? data.hpMax : 6
  const automationSources: DerivedStatSourceLine[] = []

  if (hasFocusedCard(data.cards, CHARACTER_CARD_IDS.giantEndurance)) {
    automationSources.push({ label: CHARACTER_CARD_LABELS.giantEndurance, value: 1 })
  }

  if (hasFocusedCard(data.cards, CHARACTER_CARD_IDS.schoolOfWarFoundation)) {
    automationSources.push({ label: CHARACTER_CARD_LABELS.schoolOfWarFoundation, value: 1 })
  }

  const ruleSources = getRuleSetDerivedStatSources(data)
  automationSources.push(...ruleSources.hpMax)
  return resourceMaxBreakdown(data.ruleSetId, { label: "基础生命槽", value: storedBase }, automationSources)
}

export function getDisplayedHpMax(data: HpMaxInput): number {
  return calculateHpMaxBreakdown(data).total
}

export function convertDisplayedHpMaxToStoredBase(data: HpMaxInput, displayedValue: number): number {
  return resourceStoredBase(calculateHpMaxBreakdown(data), displayedValue)
}

export function calculateStressMaxBreakdown(data: StressMaxInput): ResourceMaxBreakdown {
  const storedBase = typeof data.stressMax === "number" ? data.stressMax : 6
  const automationSources: DerivedStatSourceLine[] = []

  if (hasFocusedCard(data.cards, CHARACTER_CARD_IDS.humanHighStamina)) {
    automationSources.push({ label: CHARACTER_CARD_LABELS.humanHighStamina, value: 1 })
  }

  if (hasFocusedCard(data.cards, CHARACTER_CARD_IDS.vengeanceFoundation)) {
    automationSources.push({ label: CHARACTER_CARD_LABELS.vengeanceFoundation, value: 1 })
  }

  const ruleSources = getRuleSetDerivedStatSources(data)
  automationSources.push(...ruleSources.stressMax)
  return resourceMaxBreakdown(data.ruleSetId, { label: "基础压力槽", value: storedBase }, automationSources)
}

export function getDisplayedStressMax(data: StressMaxInput): number {
  return calculateStressMaxBreakdown(data).total
}

export function convertDisplayedStressMaxToStoredBase(data: StressMaxInput, displayedValue: number): number {
  return resourceStoredBase(calculateStressMaxBreakdown(data), displayedValue)
}

export function convertDisplayedEvasionToManualModifier(data: EvasionInput, displayedValue: string): string {
  if (!displayedValue.trim()) {
    return ""
  }

  const breakdown = calculateEvasionBreakdown({
    ...data,
    evasion: "",
    evasionManualModifier: "",
  })

  return String(safeEvaluateExpression(displayedValue) - (breakdown.total || 0))
}

export function convertDisplayedArmorValueToManualModifier(data: ArmorInput, displayedValue: string): string {
  if (!displayedValue.trim()) {
    return ""
  }

  const breakdown = calculateArmorValueBreakdown({
    ...data,
    armorValue: "",
    armorValueManualModifier: "",
  })

  return String(safeEvaluateExpression(displayedValue) - (breakdown.total || 0))
}

export function convertDisplayedDamageThresholdToManualModifier(
  data: ThresholdInput,
  threshold: "minor" | "major",
  displayedValue: string,
): string {
  if (!displayedValue.trim()) {
    return ""
  }

  const breakdown = calculateDamageThresholdBreakdown({
    ...data,
    minorThresholdManualModifier: "",
    majorThresholdManualModifier: "",
  })
  const baseTotal = threshold === "minor" ? breakdown.minor.total || 0 : breakdown.major.total || 0

  return String(safeEvaluateExpression(displayedValue) - baseTotal)
}

function getDamageThresholdContext(data: ThresholdInput, combat: ReturnType<typeof createCombatContext>) {
  const { wearingArmor, cardIds, domainCardIds, domainCounts, ruleSources } = combat
  const bareBonesActive = domainCardIds.has(DOMAIN_CARD_IDS.bareBones) && !wearingArmor
  const minorBaseSources: DerivedStatSourceLine[] = []
  const majorBaseSources: DerivedStatSourceLine[] = []
  const minorBonusSources: DerivedStatSourceLine[] = []
  const majorBonusSources: DerivedStatSourceLine[] = []
  let minorBase: number | null = null
  let majorBase: number | null = null

  if (bareBonesActive) {
    const tier = getCharacterTier(data.level)
    const thresholds = BARE_BONES_THRESHOLDS[tier] || BARE_BONES_THRESHOLDS[1]
    const levelBonus = parseLevelNumber(data.level)
    minorBase = thresholds.minor
    majorBase = thresholds.major
    minorBaseSources.push({ label: DOMAIN_CARD_LABELS.bareBones, value: thresholds.minor })
    majorBaseSources.push({ label: DOMAIN_CARD_LABELS.bareBones, value: thresholds.major })
    if (levelBonus !== 0) {
      minorBonusSources.push({ label: "等级", value: levelBonus })
      majorBonusSources.push({ label: "等级", value: levelBonus })
    }
  } else {
    const [minorPart = "", majorPart = ""] = (data.armorThreshold || "").split("/")

    if (hasNumericInput(minorPart)) {
      minorBase = safeEvaluateExpression(minorPart)
      minorBaseSources.push({ label: "基础阈值", value: minorBase })
    }

    if (hasNumericInput(majorPart)) {
      majorBase = safeEvaluateExpression(majorPart)
      majorBaseSources.push({ label: "基础阈值", value: majorBase })
    }

    const levelBonus = parseLevelNumber(data.level)
    if (levelBonus !== 0) {
      if (minorBase !== null) {
        minorBonusSources.push({ label: "等级", value: levelBonus })
      }
      if (majorBase !== null) {
        majorBonusSources.push({ label: "等级", value: levelBonus })
      }
    }
  }

  if (wearingArmor && domainCardIds.has(DOMAIN_CARD_IDS.fortifiedArmor)) {
    minorBonusSources.push({ label: DOMAIN_CARD_LABELS.fortifiedArmor, value: 2 })
    majorBonusSources.push({ label: DOMAIN_CARD_LABELS.fortifiedArmor, value: 2 })
  }

  if (data.domainCardAutomation?.vitalityChoices?.includes("threshold")) {
    minorBonusSources.push({ label: DOMAIN_CARD_LABELS.vitality, value: 2 })
    majorBonusSources.push({ label: DOMAIN_CARD_LABELS.vitality, value: 2 })
  }

  if (domainCardIds.has(DOMAIN_CARD_IDS.riseUp)) {
    const proficiencyBonus = getProficiencyCount(data.proficiency)
    if (proficiencyBonus !== 0) {
      majorBonusSources.push({ label: DOMAIN_CARD_LABELS.riseUp, value: proficiencyBonus })
    }
  }

  if ((domainCounts.get("利刃") ?? 0) >= 4 && domainCardIds.has(DOMAIN_CARD_IDS.bladeTouched)) {
    majorBonusSources.push({ label: DOMAIN_CARD_LABELS.bladeTouched, value: 4 })
  }

  if ((domainCounts.get("辉耀") ?? 0) >= 4 && domainCardIds.has(DOMAIN_CARD_IDS.splendorTouched)) {
    majorBonusSources.push({ label: DOMAIN_CARD_LABELS.splendorTouched, value: 3 })
  }

  const ancestryThresholdBonus = cardIds.has(CHARACTER_CARD_IDS.galapaShell)
    ? getProficiencyCount(data.proficiency)
    : 0
  if (ancestryThresholdBonus !== 0) {
    minorBonusSources.push({ label: CHARACTER_CARD_LABELS.galapaShell, value: ancestryThresholdBonus })
    majorBonusSources.push({ label: CHARACTER_CARD_LABELS.galapaShell, value: ancestryThresholdBonus })
  }

  if (cardIds.has(CHARACTER_CARD_IDS.stalwartFoundation)) {
    minorBonusSources.push({ label: CHARACTER_CARD_LABELS.stalwartFoundation, value: 1 })
    majorBonusSources.push({ label: CHARACTER_CARD_LABELS.stalwartFoundation, value: 1 })
  }

  if (cardIds.has(CHARACTER_CARD_IDS.stalwartSpecialization)) {
    minorBonusSources.push({ label: CHARACTER_CARD_LABELS.stalwartSpecialization, value: 2 })
    majorBonusSources.push({ label: CHARACTER_CARD_LABELS.stalwartSpecialization, value: 2 })
  }

  if (cardIds.has(CHARACTER_CARD_IDS.stalwartMastery)) {
    minorBonusSources.push({ label: CHARACTER_CARD_LABELS.stalwartMastery, value: 3 })
    majorBonusSources.push({ label: CHARACTER_CARD_LABELS.stalwartMastery, value: 3 })
  }

  if (cardIds.has(CHARACTER_CARD_IDS.wingedSentinelMastery)) {
    majorBonusSources.push({ label: CHARACTER_CARD_LABELS.wingedSentinelMastery, value: 4 })
  }

  minorBonusSources.push(...ruleSources.minorThreshold)
  majorBonusSources.push(...ruleSources.majorThreshold)

  return {
    minorBase,
    majorBase,
    minorBaseSources,
    majorBaseSources,
    minorBonusSources,
    majorBonusSources,
  }
}

function getDisplayedAttributeValueNumber(attributeValue: SheetData["agility"], modifier: number): number {
  const storedBase =
    typeof attributeValue === "object" &&
    attributeValue !== null &&
    "value" in attributeValue &&
    hasNumericInput(attributeValue.value)
      ? safeEvaluateExpression(attributeValue.value || "0")
      : 0

  return storedBase + modifier
}

function getCharacterTier(level?: string): number {
  const levelNumber = parseLevelNumber(level)
  if (levelNumber >= 8) {
    return 4
  }
  if (levelNumber >= 5) {
    return 3
  }
  if (levelNumber >= 2) {
    return 2
  }
  return 1
}

function hasFocusedCard(cards: SheetData["cards"] | undefined, cardId: string): boolean {
  return (cards || []).some((card) => card?.id === cardId)
}

function parseLevelNumber(level?: string): number {
  return hasNumericInput(level) ? safeEvaluateExpression(level || "0") : 0
}

function getProficiencyCount(proficiency?: number | boolean[]): number {
  if (typeof proficiency === "number") {
    return proficiency
  }

  if (Array.isArray(proficiency)) {
    return proficiency.filter(Boolean).length
  }

  return 0
}

function parseModifier(value?: string): number {
  return hasNumericInput(value) ? safeEvaluateExpression(value || "0") : 0
}

function hasNumericInput(value?: string): boolean {
  return !!value && value.trim() !== ""
}

function sumSources(sources: DerivedStatSourceLine[]): number {
  return sources.reduce((total, source) => total + source.value, 0)
}

