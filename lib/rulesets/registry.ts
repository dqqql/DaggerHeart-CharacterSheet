import type { RuleSetId } from "@/lib/sheet-data"
import { daggerheartRuleSet } from "@/lib/rulesets/daggerheart/definition"
import { rhodesIslandRuleSet } from "@/lib/rulesets/rhodes-island/definition"
import type { RuleSetModule } from "@/lib/rulesets/types"

export { RULE_SET_LABELS, RULE_SET_METADATA } from "@/lib/rulesets/metadata"

// Sheet normalization and export call these hooks synchronously. Their data
// modules contain only rules used by those paths, independent of the picker catalog.
const RULE_SET_MODULES = {
  daggerheart: daggerheartRuleSet,
  "rhodes-island": rhodesIslandRuleSet,
} satisfies Record<RuleSetId, RuleSetModule>

export function getRuleSetModule(id: RuleSetId): RuleSetModule {
  return RULE_SET_MODULES[id]
}
