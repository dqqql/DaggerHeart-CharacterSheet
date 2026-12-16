import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'
import { createStoreActions } from '@/card/stores/store-actions'
import { CardType } from '@/card/card-types'
import { BUILTIN_BATCH_ID, DEFAULT_CONFIG, STORAGE_KEYS, type UnifiedCardStore } from '@/card/stores/store-types'
import type { RuleSetId } from '@/lib/sheet-data'

const seedKey = 'dh_preinstalled_packs_v1'

function makeStore(ruleSetId: RuleSetId = 'daggerheart') {
  return createStore<UnifiedCardStore>()((set, get) => ({
    cards: new Map(),
    batches: new Map(),
    cardsByType: new Map(),
    cardsByRuleSetAndType: new Map(),
    index: { batches: {}, totalCards: 0, totalBatches: 0, lastUpdate: '' },
    aggregatedCustomFields: null,
    aggregatedVariantTypes: null,
    subclassCardIndex: null,
    levelCardIndex: null,
    batchKeywordIndex: null,
    batchLevelIndex: null,
    cacheValid: false,
    initialized: false,
    loading: false,
    error: null,
    config: DEFAULT_CONFIG,
    stats: null,
    imageService: {
      initialized: false,
      cache: new Map(),
      cacheOrder: [],
      loadingImages: new Set(),
      failedImages: new Set(),
      maxCacheSize: 100,
    },
    ...createStoreActions(set, get, () => ruleSetId),
    _preprocessCardImages: vi.fn(),
    initializeImageService: vi.fn().mockResolvedValue(undefined),
  }))
}

function hopeFearBatches(store: ReturnType<typeof makeStore>) {
  return [...store.getState().batches.values()].filter(batch => batch.name.replace(/\s/g, '') === '希望与恐惧')
}

describe('希望与恐惧 preinstall', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('seeds the supplied pack once as an enabled, removable Daggerheart batch', async () => {
    const store = makeStore()
    expect((await store.getState().initializeSystem()).initialized).toBe(true)
    const [batch] = hopeFearBatches(store)
    expect(batch).toMatchObject({
      name: '希望与恐惧',
      fileName: '希望与恐惧dhsheet卡包v1.0.json',
      cardCount: 67,
      isSystemBatch: false,
      disabled: false,
      sourceKind: 'json',
    })
    expect(batch.cardIds).toHaveLength(67)
    expect(store.getState().loadCardsByRuleSetAndType('daggerheart', CardType.Profession)
      .filter(card => card.batchId === batch.id)).toHaveLength(4)
    expect(store.getState().loadCardsByRuleSetAndType('rhodes-island', CardType.Profession)
      .filter(card => card.batchId === batch.id)).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem(seedKey)!)).toContain('hope-fear-v1')
    const storedPayload = localStorage.getItem(`${STORAGE_KEYS.BATCH_PREFIX}${batch.id}`)!
    expect(storedPayload).not.toBeNull()
    expect(store.getState().getBatchManagementRows().find(row => row.id === batch.id)?.storageSize)
      .toBe(new TextEncoder().encode(storedPayload).length)
  })

  it('keeps a manual disable across reloads', async () => {
    const first = makeStore()
    await first.getState().initializeSystem()
    const [batch] = hopeFearBatches(first)
    expect(await first.getState().setBatchDisabled(batch.id, true)).toBe(true)
    const reloaded = makeStore()
    await reloaded.getState().initializeSystem()
    expect(hopeFearBatches(reloaded)).toHaveLength(1)
    expect(hopeFearBatches(reloaded)[0].disabled).toBe(true)
    expect(reloaded.getState().getCardById(batch.cardIds[0])).toBeNull()
  })

  it('keeps a manual deletion across reloads without resurrecting the pack', async () => {
    const first = makeStore()
    await first.getState().initializeSystem()
    const [batch] = hopeFearBatches(first)
    expect(first.getState().removeBatch(batch.id)).toBe(true)
    expect(JSON.parse(localStorage.getItem(seedKey)!)).toContain('hope-fear-v1')
    const reloaded = makeStore()
    await reloaded.getState().initializeSystem()
    expect(hopeFearBatches(reloaded)).toHaveLength(0)
    expect(localStorage.getItem(`${STORAGE_KEYS.BATCH_PREFIX}${batch.id}`)).toBeNull()
  })

  it('recognizes a previously imported matching batch and records it without duplicating', async () => {
    const first = makeStore()
    await first.getState().initializeSystem()
    const [batch] = hopeFearBatches(first)
    localStorage.removeItem(seedKey)
    const index = JSON.parse(localStorage.getItem(STORAGE_KEYS.INDEX)!)
    index.batches[batch.id].name = ' 希望 与 恐惧 '
    localStorage.setItem(STORAGE_KEYS.INDEX, JSON.stringify(index))
    const reloaded = makeStore()
    await reloaded.getState().initializeSystem()
    expect(hopeFearBatches(reloaded)).toHaveLength(1)
    expect(reloaded.getState().batches.size).toBe(first.getState().batches.size)
    expect(JSON.parse(localStorage.getItem(seedKey)!)).toContain('hope-fear-v1')
  })

  it('never lists the preinstalled Daggerheart cards in Rhodes Island pickers', async () => {
    const store = makeStore('rhodes-island')
    await store.getState().initializeSystem()
    const [batch] = hopeFearBatches(store)
    expect(batch.cardCount).toBe(67)
    for (const type of Object.values(CardType)) {
      expect(store.getState().loadCardsByRuleSetAndType('rhodes-island', type)
        .some(card => card.batchId === batch.id)).toBe(false)
    }
  })

  it('does not rewrite the pack or builtin payload on a subsequent boot', async () => {
    const first = makeStore()
    await first.getState().initializeSystem()
    const [batch] = hopeFearBatches(first)
    const write = vi.spyOn(Storage.prototype, 'setItem')
    const reloaded = makeStore()
    await reloaded.getState().initializeSystem()
    expect(write.mock.calls.some(([key]) => key === `${STORAGE_KEYS.BATCH_PREFIX}${batch.id}`)).toBe(false)
    expect(write.mock.calls.some(([key]) => key === `${STORAGE_KEYS.BATCH_PREFIX}${BUILTIN_BATCH_ID}`)).toBe(false)
    expect(write.mock.calls.some(([key]) => key === seedKey)).toBe(false)
  })
})

it("restores the removable preinstalled pack explicitly after deletion", async () => {
  localStorage.clear()
  try {
    const store = makeStore()
    await store.getState().initializeSystem()
    const [batch] = hopeFearBatches(store)
    store.getState().removeBatch(batch.id)
    expect((await store.getState().restoreHopeFearPack()).success).toBe(true)
    expect(hopeFearBatches(store)).toHaveLength(1)
    expect(hopeFearBatches(store)[0].packageId).toBe("hope-fear-v1")
  } finally {
    localStorage.clear()
  }
})
