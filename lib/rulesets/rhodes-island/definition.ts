import { BUILTIN_BATCH_ID } from "@/card/stores/store-types"
import { RULE_SET_METADATA } from "@/lib/rulesets/metadata"
import { armorItems } from "@/data/list/rhodes-island-armor"
import {
  applyRhodesIslandAutomation,
  getRhodesProfessionHopeFeature,
} from "@/lib/rulesets/rhodes-island/automation"
import { getRhodesDerivedStatSources } from "@/lib/rulesets/rhodes-island/derived-stats"
import { getRhodesDomainFilterOptions } from "@/lib/rulesets/rhodes-island/domain-filter"
import { withRhodesIslandDefaultAncestryExperience } from "@/lib/rulesets/rhodes-island/experience"
import type {
  BatchCard,
  CardBatchOption,
  RuleSetModule,
} from "@/lib/rulesets/types"

function getRhodesIslandBatchOptions(
  _batches: CardBatchOption[],
  cards: BatchCard[],
): CardBatchOption[] {
  const cardCount = cards.filter(
    card =>
      card.batchId === BUILTIN_BATCH_ID &&
      (card.ruleSetId === "rhodes-island" || card.ruleset === "rhodes-island"),
  ).length

  return [{ id: BUILTIN_BATCH_ID, name: "内置卡牌包", cardCount }]
}

export const rhodesIslandRuleSet: RuleSetModule = {
  ...RULE_SET_METADATA["rhodes-island"],
  normalizeSheetData: applyRhodesIslandAutomation,
  prepareForExport: withRhodesIslandDefaultAncestryExperience,
  getDerivedStatSources: getRhodesDerivedStatSources,
  getProfessionHopeFeature: getRhodesProfessionHopeFeature,
  getArmorCatalog: () => armorItems,
  getBatchOptions: getRhodesIslandBatchOptions,
  formatDomainFilterOptions: getRhodesDomainFilterOptions,
}
