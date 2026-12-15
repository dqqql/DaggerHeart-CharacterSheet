import type { CharacterAttributeKey } from "@/types/preset-equipment"

// Values in old saves already include their upgrades. Keep those values and
// record only proven, reversible deltas, never a before/after sheet snapshot.
export type Contribution =
  | { type: "hp" | "stress" | "proficiency" | "evasion"; delta: number }
  | { type: "attribute"; values: Partial<Record<CharacterAttributeKey, number>>; epoch: number }
  | { type: "experience"; values: Record<string, number> }
  | { type: "card"; instanceId: string }

export interface Growth {
  choices?: Record<string, Contribution>
  experienceIds?: string[]
  proficiencyBase?: number
  hpOverflow?: number
  markEpoch?: number
  fixedItem?: string
  attributeBases?: Partial<Record<CharacterAttributeKey, number>>
  vitality?: { hp: number; stress: number }
  master?: Record<string, number>
}

// Unknown or corrupt history behaves like a legacy checkbox: uncheck only.
export function normalizeGrowth(raw: unknown): Growth | undefined {
  if (!raw || typeof raw !== "object") return
  const data = raw as Growth
  const result: Growth = {}
  const deltas = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v)
    && Object.values(v).every(Number.isFinite)
  if (Number.isSafeInteger(data.hpOverflow) && data.hpOverflow) result.hpOverflow = data.hpOverflow
  if (Number.isFinite(data.proficiencyBase)) result.proficiencyBase = data.proficiencyBase
  if (Number.isSafeInteger(data.markEpoch)) result.markEpoch = data.markEpoch
  if (typeof data.fixedItem === "string") result.fixedItem = data.fixedItem
  if (Array.isArray(data.experienceIds) && data.experienceIds.every(id => typeof id === "string" && id)
    && new Set(data.experienceIds).size === data.experienceIds.length) result.experienceIds = data.experienceIds
  if (data.vitality && [data.vitality.hp, data.vitality.stress].every(n => n === 0 || n === 1)) result.vitality = data.vitality
  if (deltas(data.master)) result.master = data.master
  if (deltas(data.attributeBases)) result.attributeBases = data.attributeBases
  const choices: Record<string, Contribution> = {}
  for (const [key, effect] of Object.entries(data.choices ?? {})) {
    if (!/^tier[123]-\d+(-\d+)?$/.test(key) || !effect) continue
    switch (effect.type) {
      case "attribute":
        if (!deltas(effect.values) || !Number.isSafeInteger(effect.epoch)) continue
        break
      case "experience": if (!deltas(effect.values)) continue; break
      case "card": if (!effect.instanceId || typeof effect.instanceId !== "string") continue; break
      case "hp": case "stress": case "proficiency": case "evasion":
        if (!Number.isFinite(effect.delta)) continue
        break
      default: continue
    }
    choices[key] = effect
  }
  if (Object.keys(choices).length) result.choices = choices
  return result
}

// Preserve the part hidden by the 0–18 limit when switching professions or
// undoing a contribution. Only the effective max belongs in resource controls.
export function adjustHpMax(current: number, delta: number, nextGrowth: Growth) {
  const raw = current + (nextGrowth.hpOverflow ?? 0) + delta
  const max = Math.max(0, Math.min(18, raw))
  if (raw === max) delete nextGrowth.hpOverflow
  else nextGrowth.hpOverflow = raw - max
  return max
}

export function totalUpgrade(growth: Growth | undefined, type: "hp" | "stress" | "proficiency" | "evasion") {
  return Object.values(growth?.choices ?? {}).reduce((sum, item) =>
    sum + (item.type === type ? item.delta : 0), 0)
}
