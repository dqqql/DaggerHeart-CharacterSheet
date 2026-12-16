import type { SheetData } from './sheet-data'

export const DHOL_SPELLCAST_TRAITS = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'] as const
export type DholSpellcastTrait = (typeof DHOL_SPELLCAST_TRAITS)[number]
export const DHOL_SPELLCAST_TRAIT_LABELS: Record<DholSpellcastTrait, string> = {
  agility: '敏捷',
  strength: '力量',
  finesse: '灵巧',
  instinct: '本能',
  presence: '风度',
  knowledge: '知识',
}

// Only old sheets without any flag can use a structured subclass hint.
// Free-form descriptions often mention unrelated attributes.
export function legacySpellcastTrait(sheetData: Partial<SheetData>): DholSpellcastTrait | null {
  if (DHOL_SPELLCAST_TRAITS.some((key) => typeof sheetData[key]?.spellcasting === 'boolean')) return null
  const legacy = sheetData as SheetData & { spellcastTrait?: unknown; spellcast?: unknown }
  const hint =
    'spellcastTrait' in legacy
      ? legacy.spellcastTrait
      : (legacy.spellcast ?? sheetData.cards?.[1]?.cardSelectDisplay?.item3)
  return DHOL_SPELLCAST_TRAITS.find((key) => hint === key || hint === DHOL_SPELLCAST_TRAIT_LABELS[key]) ?? null
}
