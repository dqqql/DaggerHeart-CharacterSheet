import { expect, it } from 'vitest'
import { createDefaultSheetData } from '@/lib/default-sheet-data'
import { serializeDholDelivery } from '@/lib/dhol-client'
import fixture from '../fixtures/dhol/p7-v2.json'

it('matches the v2 request consumed by the room and detail fixtures', () => {
  const data = createDefaultSheetData()
  data.name = '  星河  '
  data.hope = 3
  data.hp![0] = true
  data.gold[2] = true
  data.companionName = '阿云'
  data.companionWeapon = '爪击 / 近战'
  data.companionStressMax = 3
  data.companionStress = [true, false, false]
  data.trainingOptions.aware = [true]
  data.ancestry1Ref = { id: 'a', name: '人类' }
  data.ancestry2Ref = { id: 'b', name: '精灵' }
  data.mixedAncestryEnabled = true
  data.experience = ['', '引路者']
  data.experienceValues = ['3', '-1']
  data.cards[0] = { ...data.cards[0], id: 'p', name: '自制职业', type: 'profession', description: '知识检定' }
  data.inventory_cards = [
    {
      ...data.cards[0],
      id: 'star',
      type: 'variant',
      name: '星图',
      variantSpecial: { realType: '星象' },
      cardSelectDisplay: { item3: 'RC.0' },
    },
  ]
  const body = serializeDholDelivery(data)
  expect(JSON.parse(body)).toEqual(fixture)
  expect(JSON.parse(body).sheet.spellcastTrait).toBeNull()
})
