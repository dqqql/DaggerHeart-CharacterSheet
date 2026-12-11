import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createStoreActions } from '@/card/stores/store-actions'
import { BUILTIN_BATCH_ID, STORAGE_KEYS } from '@/card/stores/store-types'

function fixture() {
  const builtin = { id: BUILTIN_BATCH_ID, cardIds: ['builtin-card'], isSystemBatch: true, disabled: true }
  const custom = { id: 'custom', cardIds: ['custom-card'], isSystemBatch: false }
  const index = {
    batches: { [BUILTIN_BATCH_ID]: { disabled: true }, custom: { disabled: false } },
    totalCards: 2, totalBatches: 2, lastUpdate: 'saved',
  }
  const state: any = {
    batches: new Map([[BUILTIN_BATCH_ID, builtin], ['custom', custom]]),
    cards: new Map([['builtin-card', { id: 'builtin-card' }], ['custom-card', { id: 'custom-card' }]]),
    index: { ...index, lastUpdate: 'new boot' },
    config: { maxStorageSize: 10_000_000 },
  }
  const actions = createStoreActions(() => {}, () => state)
  return { actions, state, index }
}

describe('card storage persistence', () => {
  beforeEach(() => localStorage.clear())

  it('keeps disabled builtin metadata without writing its payload on ordinary boot', () => {
    const { actions, index } = fixture()
    const builtinKey = `${STORAGE_KEYS.BATCH_PREFIX}${BUILTIN_BATCH_ID}`
    localStorage.setItem(STORAGE_KEYS.INDEX, JSON.stringify(index))
    const write = vi.spyOn(Storage.prototype, 'setItem')
    actions._syncToLocalStorage()
    expect(localStorage.getItem(builtinKey)).toBeNull()
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.INDEX)!).batches[BUILTIN_BATCH_ID].disabled).toBe(true)
    expect(write.mock.calls.some(([key]) => key === builtinKey)).toBe(false)
    write.mockRestore()
  })

  it('restores disabled status from a legacy index before seeding bundled cards', async () => {
    const { actions, state, index } = fixture()
    localStorage.setItem(STORAGE_KEYS.INDEX, JSON.stringify(index))
    state.batches = new Map()
    state._importBuiltinCards = vi.fn().mockResolvedValue(undefined)
    await actions._seedBuiltinCards()
    expect(state._importBuiltinCards).toHaveBeenCalledWith(expect.anything(), true, expect.objectContaining({ disabled: true }))
  })

  it('retires a legacy builtin payload and updates cached sizes on custom writes', () => {
    const { actions, state } = fixture()
    const builtinKey = `${STORAGE_KEYS.BATCH_PREFIX}${BUILTIN_BATCH_ID}`
    localStorage.setItem(builtinKey, 'old builtin payload')
    actions._syncToLocalStorage()
    expect(localStorage.getItem(builtinKey)).toBeNull()
    const initial = actions.calculateStorageUsage().batchesSize
    const keys = vi.spyOn(Object, 'keys')
    actions.calculateStorageUsage()
    actions.calculateStorageUsage()
    expect(keys).not.toHaveBeenCalled()
    keys.mockRestore()
    state.cards.set('custom-card', { id: 'custom-card', name: 'a much longer custom card name' })
    actions._syncToLocalStorage()
    expect(actions.calculateStorageUsage().batchesSize).toBeGreaterThan(initial)
  })
})
