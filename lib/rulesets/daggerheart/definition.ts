import { BUILTIN_BATCH_ID } from "@/card/stores/store-types"
import { RULE_SET_METADATA } from "@/lib/rulesets/metadata"
import { armorItems } from "@/data/list/armor"
import type { SheetData } from "@/lib/sheet-data"
import type {
  BatchCard,
  CardBatchOption,
  RuleSetDerivedSources,
  RuleSetModule,
} from "@/lib/rulesets/types"

function identity(data: SheetData): SheetData {
  return data
}

function getEmptyDerivedStatSources(): RuleSetDerivedSources {
  return {
    evasion: [],
    armorValue: [],
    minorThreshold: [],
    majorThreshold: [],
    hpMax: [],
    stressMax: [],
  }
}

function getDaggerheartBatchOptions(
  batches: CardBatchOption[],
  cards: BatchCard[],
): CardBatchOption[] {
  const cardCount = cards.filter(
    card =>
      card.batchId === BUILTIN_BATCH_ID &&
      card.ruleSetId !== "rhodes-island" &&
      card.ruleset !== "rhodes-island",
  ).length

  return batches.map(batch =>
    batch.id === BUILTIN_BATCH_ID && cardCount > 0
      ? { ...batch, cardCount }
      : batch,
  )
}

function formatDaggerheartDomainFilterOptions(values: Iterable<string>) {
  return Array.from(new Set(values))
    .sort((left, right) => left.localeCompare(right, "zh-CN", { numeric: true }))
    .map(value => ({ value, label: value }))
}

export const daggerheartRuleSet = {
  ...RULE_SET_METADATA["daggerheart"],
  normalizeSheetData: identity,
  prepareForExport: identity,
  getDerivedStatSources: getEmptyDerivedStatSources,
  getProfessionHopeFeature: () => "",
  getArmorCatalog: () => armorItems,
  getBatchOptions: getDaggerheartBatchOptions,
  formatDomainFilterOptions: formatDaggerheartDomainFilterOptions,
} satisfies RuleSetModule
