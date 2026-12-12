import { afterEach, describe, expect, it, vi } from "vitest"

import { createStoreActions } from "@/card/stores/store-actions"
import { BUILTIN_BATCH_ID, CardType, STORAGE_KEYS, createRuleSetTypeKey } from "@/card/stores/store-types"
import { useUnifiedCardStore } from "@/card/stores/unified-card-store"
import type { RuleSetId } from "@/lib/sheet-data"

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

describe("unified card store initialization", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it("starts with empty rebuildable card indexes", () => {
    const initialState = useUnifiedCardStore.getInitialState()

    expect(initialState.cardsByType).toEqual(new Map())
    expect(initialState.cardsByRuleSetAndType).toEqual(new Map())
  })

  it("shares one in-flight promise across concurrent callers", async () => {
    vi.useFakeTimers()
    localStorage.setItem('dh_preinstalled_packs_v1', '["hope-fear-v1"]')
    const migration = deferred<null>()
    let state: any
    const set = vi.fn((partial: any) => {
      Object.assign(state, typeof partial === "function" ? partial(state) : partial)
    })
    const get = () => state
    const actions = createStoreActions(set as any, get as any)

    state = {
      initialized: false,
      loading: false,
      _migrateLegacyData: vi.fn(() => migration.promise),
      _loadAllCards: vi.fn().mockResolvedValue(undefined),
      _recomputeAggregations: vi.fn(),
      _rebuildCardsByType: vi.fn(),
      _rebuildSubclassIndex: vi.fn(),
      _preprocessCardImages: vi.fn(),
      initializeImageService: vi.fn().mockResolvedValue(undefined),
      _syncToLocalStorage: vi.fn(),
      _computeStats: vi.fn(() => ({ totalCards: 0 })),
    }

    const first = actions.initializeSystem()
    const second = actions.initializeSystem()

    expect(second).toBe(first)
    expect(state._migrateLegacyData).toHaveBeenCalledTimes(1)

    migration.resolve(null)
    await expect(Promise.all([first, second])).resolves.toEqual([
      { initialized: true, migrationResult: null },
      { initialized: true, migrationResult: null },
    ])
    expect(state._loadAllCards).toHaveBeenCalledTimes(1)
    expect(state._rebuildCardsByType).toHaveBeenCalledTimes(1)
    expect(state.initialized).toBe(true)
    expect(state.initializeImageService).not.toHaveBeenCalled()
    await vi.runOnlyPendingTimersAsync()
    expect(state.initializeImageService).toHaveBeenCalledTimes(1)
  })

  it("clears the in-flight cache after a failed attempt so initialization can retry", async () => {
    vi.useFakeTimers()
    localStorage.setItem('dh_preinstalled_packs_v1', '["hope-fear-v1"]')
    vi.spyOn(console, "error").mockImplementation(() => {})
    let state: any
    const set = vi.fn((partial: any) => {
      Object.assign(state, typeof partial === "function" ? partial(state) : partial)
    })
    const get = () => state
    const actions = createStoreActions(set as any, get as any)

    state = {
      initialized: false,
      loading: false,
      _migrateLegacyData: vi
        .fn()
        .mockRejectedValueOnce(new Error("failed"))
        .mockResolvedValueOnce(null),
      _loadAllCards: vi.fn().mockResolvedValue(undefined),
      _recomputeAggregations: vi.fn(),
      _rebuildCardsByType: vi.fn(),
      _rebuildSubclassIndex: vi.fn(),
      _preprocessCardImages: vi.fn(),
      initializeImageService: vi.fn().mockResolvedValue(undefined),
      _syncToLocalStorage: vi.fn(),
      _computeStats: vi.fn(() => ({ totalCards: 0 })),
    }

    await expect(actions.initializeSystem()).resolves.toEqual({ initialized: false })
    await expect(actions.initializeSystem()).resolves.toEqual({
      initialized: true,
      migrationResult: null,
    })
    expect(state._migrateLegacyData).toHaveBeenCalledTimes(2)
    expect(state._loadAllCards).toHaveBeenCalledTimes(1)
    await vi.runOnlyPendingTimersAsync()
  })

  it.each(["daggerheart", "rhodes-island"] as const)(
    "boots %s from compiled cards, then extends the same batch for the manager",
    async (firstRuleSet) => {
      vi.useFakeTimers()
      let activeRuleSet: RuleSetId | undefined = firstRuleSet
      const state = { ...useUnifiedCardStore.getInitialState() }
      const set: Parameters<typeof createStoreActions>[0] = partial => {
        Object.assign(state, typeof partial === "function" ? partial(state) : partial)
      }
      Object.assign(state, createStoreActions(set, () => state, () => activeRuleSet))
      const convert = vi.spyOn(state, "_convertImportData")
      const preprocess = vi.spyOn(state, "_preprocessCardImages")
      const computeStats = vi.spyOn(state, "_computeStats")
      const builtinKey = `${STORAGE_KEYS.BATCH_PREFIX}${BUILTIN_BATCH_ID}`
      localStorage.setItem(builtinKey, "legacy builtin cards")
      localStorage.setItem(STORAGE_KEYS.INDEX, JSON.stringify({
        batches: { [BUILTIN_BATCH_ID]: { disabled: true } },
      }))

      await expect(state.initializeSystem()).resolves.toMatchObject({ initialized: true })
      const otherRuleSet = firstRuleSet === "daggerheart" ? "rhodes-island" : "daggerheart"
      expect(state.cards.size).toBe(firstRuleSet === "daggerheart" ? 388 : 430)
      expect(state.batches.get(BUILTIN_BATCH_ID)?.disabled).toBe(true)
      expect(state.cardsByRuleSetAndType.get(createRuleSetTypeKey(firstRuleSet, CardType.Domain))?.length).toBeGreaterThan(0)
      expect(state.cardsByRuleSetAndType.get(createRuleSetTypeKey(otherRuleSet, CardType.Domain))?.length ?? 0)
        .toBe(firstRuleSet === 'rhodes-island' ? 21 : 0)
      expect(preprocess).not.toHaveBeenCalled()
      expect(computeStats).not.toHaveBeenCalled()
      await vi.runOnlyPendingTimersAsync()
      expect(localStorage.getItem(builtinKey)).toBeNull()
      const savedIndex = localStorage.getItem(STORAGE_KEYS.INDEX)

      activeRuleSet = otherRuleSet
      await expect(state.initializeSystem()).resolves.toMatchObject({ initialized: true })
      expect(state.cards.size).toBe(751)
      expect(state.cardsByRuleSetAndType.get(createRuleSetTypeKey(otherRuleSet, CardType.Domain))?.length).toBeGreaterThan(0)
      activeRuleSet = undefined
      await expect(state.initializeSystem()).resolves.toMatchObject({ initialized: true })
      await vi.runOnlyPendingTimersAsync()
      expect(state.batches.get(BUILTIN_BATCH_ID)?.disabled).toBe(true)
      expect(localStorage.getItem(STORAGE_KEYS.INDEX)).toBe(savedIndex)
      expect(convert).toHaveBeenCalledTimes(1)
      expect(preprocess).toHaveBeenCalledTimes(1)
    },
  )
})
