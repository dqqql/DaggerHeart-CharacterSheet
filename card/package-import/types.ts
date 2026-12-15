import type { ImportData } from '@/card/card-types'

export interface CardPackageState extends ImportData {
  isModified?: boolean
  lastSaved?: Date
}

export type CardType = 'profession' | 'ancestry' | 'variant' | 'community' | 'subclass' | 'domain'
