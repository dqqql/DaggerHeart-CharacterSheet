import { createEmptyCard, isEmptyCard } from "@/card/card-types"
import { getDisplayedHpMax, getDisplayedStressMax } from "./domain-card-derived-stats"
import { adjustHpMax } from "./growth-data"
import { experienceIds, undoExperiences } from "./growth"
import { safeEvaluateExpression } from "./number-utils"
import type { DomainCardAutomationState, SheetData } from "./sheet-data"

type Id = "vitality" | "master-of-the-craft"
type Selection =
  | { id: "vitality"; choices: NonNullable<DomainCardAutomationState["vitalityChoices"]> }
  | { id: "master-of-the-craft"; targets: NonNullable<DomainCardAutomationState["masterOfTheCraft"]> }

export function hasEffect(data: SheetData, id: Id) {
  const state = data.domainCardAutomation
  return !!(state?.appliedPermanentCardIds?.includes(id)
    || (id === "vitality" ? state?.vitalityChoices?.length : state?.masterOfTheCraft))
}

export function focusedSlot(data: SheetData, id: Id) {
  return data.cards.findIndex((card, i) => i >= 5 && card?.type === "domain" && card.name && card.id === id)
}

// Old records cannot prove how much was actually added at the cap, nor which
// experience a historical array index refers to. Leave those stored totals alone.
export function removePermanent(data: SheetData, id: Id): Partial<SheetData> {
  if (!hasEffect(data, id)) return {}
  const growth = { ...data.growth }
  const state = {
    ...data.domainCardAutomation,
    appliedPermanentCardIds: (data.domainCardAutomation?.appliedPermanentCardIds ?? []).filter(v => v !== id),
  }
  const next: Partial<SheetData> = { growth, domainCardAutomation: state }
  if (id === "vitality") {
    if (growth.vitality) {
      next.hpMax = adjustHpMax(data.hpMax ?? 6, -growth.vitality.hp, growth)
      next.stressMax = Math.max(0, (data.stressMax ?? 6) - growth.vitality.stress)
    }
    delete growth.vitality
    delete state.vitalityChoices
  } else {
    if (growth.master) next.experienceValues = undoExperiences(data, growth.master)
    delete growth.master
    delete state.masterOfTheCraft
  }
  return next
}

// Build the complete patch before committing. A failed move or cancelled
// selection cannot withdraw an existing choice or award a partial bonus.
export function choosePermanent(data: SheetData, selection: Selection, reselect = false): Partial<SheetData> {
  const { id } = selection
  const applied = hasEffect(data, id)
  if (applied !== reselect) return {}
  const slot = focusedSlot(data, id)
  if (!applied && slot < 0) return {}
  const next = removePermanent(data, id)
  if (!applied) {
    const inventory = [...(data.inventory_cards ?? [])]
    while (inventory.length < 20) inventory.push(createEmptyCard())
    const empty = inventory.findIndex((card, i) => i < 20 && isEmptyCard(card))
    if (empty < 0) return {}
    next.cards = [...data.cards]
    inventory[empty] = data.cards[slot]
    next.cards[slot] = createEmptyCard()
    next.inventory_cards = inventory
  }

  const base = { ...data, ...next }
  const state = next.domainCardAutomation = {
    ...base.domainCardAutomation,
    appliedPermanentCardIds: [...(base.domainCardAutomation?.appliedPermanentCardIds ?? []), id],
  }
  const growth = next.growth = { ...base.growth }
  if (selection.id === "vitality") {
    const { choices } = selection
    if (choices.length !== 2 || new Set(choices).size !== 2) return {}
    const hp = choices.includes("hp") && getDisplayedHpMax(base) < 18 ? 1 : 0
    const stress = choices.includes("stress") && getDisplayedStressMax(base) < 18 ? 1 : 0
    next.hpMax = adjustHpMax(base.hpMax ?? 6, hp, growth)
    next.stressMax = (base.stressMax ?? 6) + stress
    growth.vitality = { hp, stress }
    state.vitalityChoices = [...choices]
  } else {
    const { mode, indices } = selection.targets
    const amount = mode === "two-plus-two" ? 2 : 3
    if (indices.length !== (amount === 2 ? 2 : 1) || new Set(indices).size !== indices.length) return {}
    const ids = growth.experienceIds = experienceIds(base)
    const values = [...(base.experienceValues ?? [])]
    const deltas: Record<string, number> = {}
    for (const index of indices) {
      if (!base.experience[index]?.trim() || !ids[index]) return {}
      deltas[ids[index]] = amount
      values[index] = String(safeEvaluateExpression(values[index] || "0") + amount)
    }
    growth.master = deltas
    next.experienceValues = values
    state.masterOfTheCraft = { mode, indices: [...indices] }
  }
  return next
}
