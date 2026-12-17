import { ALL_CARD_TYPES, type ExtendedStandardCard } from "@/card/card-types"
import { isSheetCustomCard } from "./sheet-custom-card-utils"

export const legacyCostKeys = ["recallCost", "recall", "回想", "召回", "回想费用", "召回费用"] as const

function integer(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return
  if (/^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value))) return Number(value)
}

export function displayCost(value: unknown) {
  return typeof value === "string" ? integer(value.match(/^RC\.\s*(\d+)$/i)?.[1]) : undefined
}

/** Domain cards store cost in slot 3. The private editor reserves slots 1–3 for tags. */
export function getCardDisplay(card: ExtendedStandardCard) {
  const legacy = card as ExtendedStandardCard & Partial<Record<typeof legacyCostKeys[number] | "等级" | "realType", unknown>>
  const variant = card.type === "variant"
  const privateCard = isSheetCustomCard(card)
  const real = card.variantSpecial?.realType || legacy.realType
  const typeLabel = variant
    ? (typeof real === "string" && real.trim()) || (privateCard ? "自定义" : "野兽形态")
    : ALL_CARD_TYPES.get(card.type) ?? card.type
  const display = card.cardSelectDisplay
  const recallCost = legacyCostKeys.map(key => integer(legacy[key])).find(n => n !== undefined)
    ?? (variant ? displayCost(display?.item4) : undefined)
    ?? (privateCard && variant ? undefined : displayCost(display?.item3))
  const tags = [display?.item1, display?.item2,
    (privateCard && variant) || displayCost(display?.item3) === undefined ? display?.item3 : undefined,
    (variant && displayCost(display?.item4) !== undefined) || (card.type === "domain" && /^LV\.\s*\d+$/i.test(display?.item4 ?? ""))
      ? undefined : display?.item4,
  ].filter((value): value is string => typeof value === "string" && !!value.trim())
  return { typeLabel, level: integer(card.level) ?? integer(legacy.等级), recallCost, tags }
}
