import { describe, expect, it } from 'vitest'
import { MARTIAL_STANCES } from '@/character/martial-stances/catalog'
describe('martial stance rules', () => {
  it('contains every stance once, four per tier, with complete names and effects', () => {
    expect(MARTIAL_STANCES).toHaveLength(16)
    expect(new Set(MARTIAL_STANCES.map(s => s.id)).size).toBe(16)
    for (const tier of [1, 2, 3, 4]) expect(MARTIAL_STANCES.filter(s => s.tier === tier)).toHaveLength(4)
    expect(MARTIAL_STANCES.find(s => s.id === 'vigilant')?.effect).toContain('d6')
    expect(MARTIAL_STANCES.find(s => s.id === 'grappling')?.effect).toContain('近距离范围')
  })
})
