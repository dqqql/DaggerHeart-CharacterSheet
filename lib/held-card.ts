import { isSheetCustomCard } from "./sheet-custom-card-utils"
import { displayCost, legacyCostKeys } from "./card-display"
import { type StandardCard, type ExtendedStandardCard, CardSource } from "@/card/card-types"
import { sheetResourceId } from "@/card/utils/hope-fear-identity"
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
  tags?: string[]
}): StandardCard {
  const { realType, recall, tags, ...display } = changes
  const original = card.originalCard ?? holdCard(card).originalCard!
  const next: StandardCard = {
    ...card, ...display, originalCard: original, editedInSheet: true, instanceId: card.instanceId ?? uuid(),
  }
  // Replaced fields must not reappear through legacy aliases after clearing.
  for (const key of [...legacyCostKeys, "等级"]) Reflect.deleteProperty(next, key)
  if (realType !== undefined && next.type === "variant") {
    Reflect.deleteProperty(next, "realType")
    next.variantSpecial = { ...next.variantSpecial, realType }
  }
  if (tags !== undefined) {
    next.cardSelectDisplay = {
      ...next.cardSelectDisplay,
      item1: tags[0] ?? "",
      item2: tags[1] ?? "",
      ...(next.type === "domain" ? {} : { item3: tags[2] ?? "" }),
    }
  }
  if (recall !== undefined || next.type === "domain" || (next.type === "variant" && displayCost(next.cardSelectDisplay?.item4) !== undefined)) {
    next.cardSelectDisplay = { ...next.cardSelectDisplay, ...(next.type === "domain"
      ? { item3: recall === undefined ? "" : "RC." + recall, item4: changes.level === undefined ? "" : "LV." + changes.level }
      : { item4: recall === undefined ? "" : "RC." + recall }) }
  }
  if (tags === undefined && next.type === "variant" && !isSheetCustomCard(card) && displayCost(next.cardSelectDisplay?.item3) !== undefined) {
    next.cardSelectDisplay = { ...next.cardSelectDisplay, item3: "" }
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

export function canUpdateHeldCard(card: ExtendedStandardCard, candidate: ExtendedStandardCard) {
  if (isSheetCustomCard(card) || isSheetCustomCard(candidate) || card.type !== candidate.type ||
      (card.ruleset ?? "daggerheart") !== (candidate.ruleset ?? "daggerheart")) return false
  if (card.packageId || candidate.packageId) {
    return !!card.packageId && card.packageId === candidate.packageId
      && sheetResourceId(card.packageId, card.type, card.id) === sheetResourceId(candidate.packageId, candidate.type, candidate.id)
  }
  if (card.source === CardSource.CUSTOM || candidate.source === CardSource.CUSTOM) return false
  return card.id === candidate.id && card.source === candidate.source
}

export function updateHeldCard(card: StandardCard, catalogueCard: StandardCard): StandardCard {
  if (!canUpdateHeldCard(card, catalogueCard)) return card
  return {
    ...holdCard(catalogueCard), id: card.id, instanceId: card.instanceId ?? uuid(),
    originalCard: card.originalCard ?? holdCard(card).originalCard, updatedFromLibrary: true,
  }
}
