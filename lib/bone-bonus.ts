import type { SheetData } from "./sheet-data"

// Legacy sheets may already contain +1 in the base value. Do not guess
// whether the user subsequently corrected it or apply another point.
export function getBoneBonus(data: Partial<Pick<SheetData, "cards" | "domainCardAutomation" | "ruleSetId">>) {
  if (data.ruleSetId === "rhodes-island" || data.domainCardAutomation?.appliedPermanentCardIds?.includes("bone-touched")) return 0
  const bone = data.cards?.filter(card => card?.type === "domain" && card.name && card.id && card.class === "骸骨")
  return bone && bone.length >= 4 && bone.some(card => card.id === "bone-touched") ? 1 : 0
}
