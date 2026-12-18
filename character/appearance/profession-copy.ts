import type { StandardCard } from "@/card/card-types"
import builtin from "@/data/cards/builtin-daggerheart.compiled.json"
import expansion from "@/data/cards/preinstalled-hope-fear.json"
import presets from "@/data/character/profession-presets.json"
import { resolveProfessionThemeId } from "./theme"

// The stock translations differ from the text printed into the reference artwork.
// Match each field separately, so editing one never masks changes to the other.
const originals = new Map([
  ...builtin.cards.filter(c => c.type === "profession").map(c =>
    [c.id.toLowerCase(), { rules: c.description, hope: c.professionSpecial?.希望特性 }] as const),
  ...expansion.profession.map(c =>
    [c.id.toLowerCase(), { rules: c.职业特性, hope: c.希望特性 }] as const),
])

export function professionCopy(card: StandardCard) {
  const id = resolveProfessionThemeId(card)
  const original = id && originals.get(id)
  const preset = id && presets[id]
  const rules = card.description
  const hope = card.professionSpecial?.希望特性
  const customRules = !preset || (rules !== original?.rules && rules !== preset.description)
  const customHope = !preset || (hope !== original?.hope && hope !== preset.hopeFeature)
  return { customRules, customHope, description: preset && !customRules ? preset.description : rules }
}
