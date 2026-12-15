import type { MartialStanceId } from './catalog'

// Archived on older sheets. The reference page never mutates this record.
export interface MartialStancesState {
  known: MartialStanceId[]
  active: MartialStanceId | null
  focus: number
}
