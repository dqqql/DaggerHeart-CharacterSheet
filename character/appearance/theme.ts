import { sheetResourceId } from '@/card/utils/hope-fear-identity'
import type { StandardCard } from '@/card/card-types'

export const DOMAIN_COLORS = {
  arcana: '#4D628A', blade: '#873E3E', bone: '#93602F', codex: '#315F63',
  grace: '#8A4567', midnight: '#343544', sage: '#416347', splendor: '#80652F',
  valor: '#526572', dread: '#4D3A69',
} as const
export type DomainId = keyof typeof DOMAIN_COLORS
export const DOMAIN_NAMES: Record<DomainId, string> = {
  arcana: '奥术', blade: '利刃', bone: '骸骨', codex: '典籍', grace: '优雅',
  midnight: '午夜', sage: '贤者', splendor: '辉耀', valor: '勇气', dread: '恐怖',
}
export const PROFESSION_THEMES = {
  bard: { name: '吟游诗人', domains: ['grace', 'codex'] },
  druid: { name: '德鲁伊', domains: ['sage', 'arcana'] },
  guardian: { name: '守护者', domains: ['valor', 'blade'] },
  ranger: { name: '游侠', domains: ['sage', 'bone'] },
  rogue: { name: '游荡者', domains: ['midnight', 'grace'] },
  seraph: { name: '神使', domains: ['splendor', 'valor'] },
  sorcerer: { name: '术士', domains: ['arcana', 'midnight'] },
  warrior: { name: '战士', domains: ['blade', 'bone'] },
  wizard: { name: '法师', domains: ['codex', 'splendor'] },
  assassin: { name: '刺客', domains: ['midnight', 'blade'] },
  brawler: { name: '格斗家', domains: ['bone', 'valor'] },
  warlock: { name: '邪术师', domains: ['dread', 'grace'] },
  witch: { name: '灵巫', domains: ['sage', 'dread'] },
} as const satisfies Record<string, { name: string; domains: readonly [DomainId, DomainId] }>
export type ProfessionThemeId = keyof typeof PROFESSION_THEMES
export function resolveProfessionThemeId(card?: StandardCard): ProfessionThemeId | undefined {
  if (!card) return undefined
  // Names and domain pairs are editable and can be shared by homebrew classes.
  const id = sheetResourceId(card.packageId, card.type, card.id)?.toLowerCase() as ProfessionThemeId
  if (!Object.prototype.hasOwnProperty.call(PROFESSION_THEMES, id)) return undefined
  return card.name === PROFESSION_THEMES[id].name ? id : undefined
}
export function resolveDomainId(value: string): DomainId | undefined {
  if (value === '恐惧') return 'dread'
  return (Object.keys(DOMAIN_COLORS) as DomainId[]).find(id => id === value.toLowerCase() || DOMAIN_NAMES[id] === value)
}

export type Appearance = "auto" | "neutral" | ProfessionThemeId
export function themeColors(mode: Appearance, card?: StandardCard) {
  const id = mode === "auto" ? resolveProfessionThemeId(card) : mode === "neutral" ? undefined : mode
  const domains = id && PROFESSION_THEMES[id]?.domains
  return {
    primary: domains ? DOMAIN_COLORS[domains[0]] : "#3D3D3D",
    secondary: domains ? DOMAIN_COLORS[domains[1]] : "#858585",
  }
}
