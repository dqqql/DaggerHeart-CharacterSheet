import { upgradeChecked } from "./upgrade-checks"
import { holdCard } from "./held-card"
import { v4 as uuid } from "uuid"
import { createEmptyCard, isEmptyCard, type StandardCard } from "@/card/card-types"
import type { CharacterAttributeKey } from "@/types/preset-equipment"
import { adjustHpMax, type Contribution, type Growth, totalUpgrade } from "./growth-data"
import type { SheetData } from "./sheet-data"
import { safeEvaluateExpression as evaluate } from "./number-utils"
import { convertDisplayedAttributeToStoredBase } from "./preset-equipment"
import { calculateEvasionBreakdown, getDisplayedHpMax, getDisplayedStressMax } from "./domain-card-derived-stats"

export const traits = ["agility", "strength", "finesse", "instinct", "presence", "knowledge"] as const

export function proficiencyCount(value: SheetData["proficiency"]) {
  return Array.isArray(value) ? value.filter(Boolean).length : value
}
const proficiencyBoxes = (count: number) => Array.from({ length: 6 }, (_, i) => i < count)
const levelBonus = (level: string) => [2, 5, 8].filter(n => Number(level) >= n).length
function proficiencyBase(data: SheetData) {
  return data.growth?.proficiencyBase ??
    proficiencyCount(data.proficiency) - levelBonus(data.level) - totalUpgrade(data.growth, "proficiency")
}

export function setProficiency(data: SheetData, count: number): Partial<SheetData> {
  return {
    proficiency: proficiencyBoxes(count),
    growth: { ...data.growth, proficiencyBase: count - levelBonus(data.level) - totalUpgrade(data.growth, "proficiency") },
  }
}

export function changeLevel(data: SheetData, level: string): Partial<SheetData> {
  if (level === data.level || (level && !/^([1-9]|10)$/.test(level))) return {}
  const base = proficiencyBase(data)
  const growth: Growth = { ...data.growth, proficiencyBase: base }
  const next: Partial<SheetData> = {
    level, growth, proficiency: proficiencyBoxes(base + levelBonus(level) + totalUpgrade(growth, "proficiency")),
  }
  if ([5, 8].some(n => (Number(data.level) || 1) < n && Number(level) >= n)) {
    growth.markEpoch = (growth.markEpoch ?? 0) + 1
    for (const key of traits) if (data[key]) next[key] = { ...data[key], checked: false }
  }
  return next
}

export function experienceIds(data: SheetData) {
  return data.experience.map((_, i) => data.growth?.experienceIds?.[i] || uuid())
}

// One changed row is a rename. For bulk permutations follow unique names;
// ambiguous replacements lose their link instead of debiting a different row.
export function remapExperienceIds(data: SheetData, rows: string[]) {
  const ids = experienceIds(data)
  if (rows.length === ids.length && rows.filter((v, i) => v !== data.experience[i]).length === 1) {
    return rows.map((v, i) => v ? ids[i] : uuid())
  }
  return rows.map((name, i) => {
    if (name === data.experience[i]) return ids[i]
    const old = data.experience.indexOf(name)
    return name && old >= 0 && data.experience.lastIndexOf(name) === old
      && rows.indexOf(name) === rows.lastIndexOf(name) ? ids[old] : uuid()
  })
}

export function undoExperiences(data: SheetData, deltas: Record<string, number>) {
  const values = [...(data.experienceValues ?? [])]
  data.growth?.experienceIds?.forEach((id, i) => {
    if (deltas[id] && data.experience[i]) values[i] = String(evaluate(values[i] || "0") - deltas[id])
  })
  return values
}

type Choice =
  | { type: "hp" | "stress" | "proficiency" }
  | { type: "attribute"; targets: Partial<Record<CharacterAttributeKey, string>> }
  | { type: "experience"; targets: Record<number, string> }
  | { type: "evasion"; target: string }
  | { type: "card"; card: StandardCard; slot: number }

export function checked(data: SheetData, key: string, index: number, value: boolean) {
  return {
    tier1: {}, tier2: {}, tier3: {}, ...data.checkedUpgrades,
    [key]: { ...data.checkedUpgrades?.[key], [index]: value },
  }
}

export function applyUpgrade(data: SheetData, key: string, index: number, choice: Choice): Partial<SheetData> {
  if (upgradeChecked(data, key, index) && (choice.type !== "card" || data.growth?.choices?.[key])) return {}
  const growth = { ...data.growth }
  const next: Partial<SheetData> = { growth, checkedUpgrades: checked(data, key, index, true) }
  let effect: Contribution
  switch (choice.type) {
    case "hp": case "stress": {
      const current = choice.type === "hp" ? getDisplayedHpMax(data) : getDisplayedStressMax(data)
      const delta = current < 18 ? 1 : 0
      const field = `${choice.type}Max` as const
      next[field] = field === "hpMax" ? adjustHpMax(data.hpMax ?? 6, delta, growth) : (data.stressMax ?? 6) + delta
      effect = { type: choice.type, delta }
      break
    }
    case "proficiency": {
      const current = proficiencyCount(data.proficiency)
      const delta = current < 6 ? 1 : 0
      growth.proficiencyBase = proficiencyBase(data)
      next.proficiency = proficiencyBoxes(current + delta)
      effect = { type: "proficiency", delta }
      break
    }
    case "attribute": {
      const values: Partial<Record<CharacterAttributeKey, number>> = {}
      for (const k of traits) {
        const target = choice.targets[k]
        if (target === undefined || !data[k]) continue
        const value = convertDisplayedAttributeToStoredBase(data, k, target)
        const original = evaluate(data[k].value || "0")
        if (growth.attributeBases?.[k] === undefined) {
          growth.attributeBases = { ...growth.attributeBases, [k]: original }
        }
        values[k] = evaluate(value || "0") - original
        next[k] = { ...data[k], checked: true, value }
      }
      effect = { type: "attribute", values, epoch: growth.markEpoch ?? 0 }
      break
    }
    case "experience": {
      const ids = growth.experienceIds = experienceIds(data)
      const values: Record<string, number> = {}
      const updated = [...(data.experienceValues ?? [])]
      for (const [row, target] of Object.entries(choice.targets)) {
        const i = Number(row)
        if (!ids[i]) continue
        values[ids[i]] = evaluate(target || "0") - evaluate(updated[i] || "0")
        updated[i] = target
      }
      next.experienceValues = updated
      effect = { type: "experience", values }
      break
    }
    case "evasion":
      effect = { type: "evasion", delta: evaluate(choice.target) - (calculateEvasionBreakdown(data).total ?? 0) }
      break
    case "card": {
      if (choice.slot < 5 || choice.slot >= 20 || !isEmptyCard(data.cards[choice.slot]) || isEmptyCard(choice.card)) return {}
      const instanceId = uuid()
      next.cards = [...data.cards]
      next.cards[choice.slot] = { ...holdCard(choice.card), instanceId }
      effect = { type: "card", instanceId }
      break
    }
  }
  growth.choices = { ...growth.choices, [key]: effect }
  return next
}

export function undoUpgrade(data: SheetData, key: string, index: number, removeCard = false): Partial<SheetData> {
  if (!upgradeChecked(data, key, index)) return {}
  const next: Partial<SheetData> = { checkedUpgrades: checked(data, key, index, false) }
  const choices = { ...data.growth?.choices }
  const effect = choices[key]
  if (!effect) return next
  delete choices[key]
  const growth = next.growth = { ...data.growth, choices }
  switch (effect.type) {
    case "hp": case "stress": {
      const field = `${effect.type}Max` as const
      next[field] = field === "hpMax" ? adjustHpMax(data.hpMax ?? 6, -effect.delta, growth)
        : Math.max(0, (data.stressMax ?? 6) - effect.delta)
      break
    }
    case "proficiency":
      next.proficiency = proficiencyBoxes(proficiencyBase(data) + levelBonus(data.level) + totalUpgrade(growth, "proficiency"))
      break
    case "attribute":
      for (const k of traits) {
        const delta = effect.values[k]
        if (delta === undefined || !data[k]) continue
        const stillMarked = Object.values(choices).some(item =>
          item.type === "attribute" && item.epoch === effect.epoch && item.values[k] !== undefined)
        next[k] = {
          ...data[k],
          value: delta ? String(evaluate(data[k].value || "0") - delta) : data[k].value,
          checked: effect.epoch === (growth.markEpoch ?? 0) && !stillMarked ? false : data[k].checked,
        }
      }
      break
    case "experience": next.experienceValues = undoExperiences(data, effect.values); break
    case "card":
      if (removeCard) {
        const matches = [...data.cards, ...(data.inventory_cards ?? [])].filter(c => c?.instanceId === effect.instanceId)
        if (matches.length === 1) {
          for (const field of ["cards", "inventory_cards"] as const) {
            const cards = data[field]
            if (cards?.includes(matches[0])) next[field] = cards.map(c => c === matches[0] ? createEmptyCard() : c)
          }
        }
      }
      break
    // Evasion bonuses are derived directly from the remaining choices.
  }
  return next
}
