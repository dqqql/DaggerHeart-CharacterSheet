import type { StandardCard } from "@/card/card-types"
import { officialKey } from "@/character/storage/card-references"
import { v4 as uuid } from "uuid"

export function holdCard(card: StandardCard): StandardCard {
  const { originalCard, instanceId, editedInSheet, updatedFromLibrary, ...base } = card
  const key = officialKey(base, false)
  if (key) base.officialImageKey = key
  if (base.imageUrl?.startsWith("blob:")) base.imageUrl = ""
  return { ...base, instanceId: uuid(), originalCard: structuredClone(base) }
}

export function reviseHeldCard(card: StandardCard, changes: Pick<StandardCard, "name" | "description" | "level" | "imageUrl"> & {
  realType?: string
  recall?: number
}): StandardCard {
  const { realType, recall, ...display } = changes
  const original = card.originalCard ?? holdCard(card).originalCard!
  const next: StandardCard = {
    ...card, ...display, originalCard: original, editedInSheet: true, instanceId: card.instanceId ?? uuid(),
  }
  if (realType !== undefined && next.type === "variant") {
    next.variantSpecial = { ...next.variantSpecial, realType }
  }
  if (recall !== undefined || next.type === "domain" || (next.type === "variant" && next.cardSelectDisplay?.item4?.startsWith("RC."))) {
    next.cardSelectDisplay = { ...next.cardSelectDisplay, ...(next.type === "domain"
      ? { item3: recall === undefined ? "" : "RC." + recall, item4: changes.level === undefined ? "" : "LV." + changes.level }
      : { item4: recall === undefined ? "" : "RC." + recall }) }
  }
  if (changes.imageUrl !== undefined && changes.imageUrl !== card.imageUrl) {
    next.officialImageKey = undefined
    next.packageImageKey = undefined
    next.hasLocalImage = false
  }
  return next
}

export function restoreHeldCard(card: StandardCard): StandardCard {
  return card.originalCard
    ? { ...structuredClone(card.originalCard), originalCard: card.originalCard, instanceId: card.instanceId }
    : card
}

export function updateHeldCard(card: StandardCard, catalogueCard: StandardCard): StandardCard {
  if (card.id !== catalogueCard.id) return card
  return {
    ...holdCard(catalogueCard), instanceId: card.instanceId ?? uuid(),
    originalCard: card.originalCard ?? holdCard(card).originalCard, updatedFromLibrary: true,
  }
}
