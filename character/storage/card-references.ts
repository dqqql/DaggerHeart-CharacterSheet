import { CardSource, type ExtendedStandardCard, type StandardCard } from "@/card/card-types"
import { v4 as uuid } from "uuid"
import type { SheetData } from "@/lib/sheet-data"

export function officialKey(card: StandardCard, legacy = true) {
  if ((card as ExtendedStandardCard).source !== CardSource.BUILTIN || card.ruleset === "rhodes-island"
    || card.packageImageKey || !card.id) return undefined
  return typeof card.officialImageKey === "string" && card.officialImageKey.startsWith("saved:") ? card.officialImageKey
    : "saved:" + (legacy ? "legacy" : uuid()) + ":" + card.id
}

export function bindOfficialCards<T extends Partial<SheetData>>(data: T, legacy: boolean): T {
  for (const field of ["cards", "inventory_cards"] as const) {
    const cards = data[field]
    if (!cards) continue
    let updated = cards
    cards.forEach((card, index) => {
      if (!card) return
      const key = officialKey(card, legacy)
      if (!key || card.officialImageKey === key) return
      if (updated === cards) updated = [...cards]
      updated[index] = { ...card, officialImageKey: key }
    })
    if (updated !== cards) data = { ...data, [field]: updated }
  }
  return data
}

export function visitCards(sheet: Partial<SheetData>, visit: (card: StandardCard) => void) {
  for (const card of [...(sheet.cards ?? []), ...(sheet.inventory_cards ?? [])]) {
    if (!card) continue
    visit(card)
    if (card.originalCard) visit(card.originalCard)
  }
}

// Includes normal archives, trash, historical single saves and unsaved edits.
// A damaged record aborts the scan so callers cannot discard an unknown reference.
export async function liveCards() {
  const { useSheetStore } = await import("@/lib/sheet-store")
  const cards: StandardCard[] = []
  const add = (card: StandardCard) => cards.push(card)
  visitCards(useSheetStore.getState().sheetData, add)
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (!key || (!key.startsWith("dh_character_") && !["charactersheet_data", "persistentFormData"].includes(key))) continue
    const record = JSON.parse(localStorage.getItem(key) ?? "null")
    if (record) visitCards(record, add)
  }
  return cards
}
