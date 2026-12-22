import { HOPE_PACKAGE, HOPE_PUBLICATION } from "@/card/market/download"
import fixture from "../fixtures/pbdh-minimal.json"
import { convert } from "@/card/market/adapter"
import type { ResourcePackageLogicalDocument } from "@/card/market/contract"
import { syncSubclassSpellcasting } from "@/lib/sheet-finalization"
import { createDefaultSheetData } from "@/lib/default-sheet-data"

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStore } from 'zustand/vanilla'
import { createStoreActions } from '@/card/stores/store-actions'
import { CardType } from '@/card/card-types'
import { BUILTIN_BATCH_ID, DEFAULT_CONFIG, STORAGE_KEYS, type UnifiedCardStore } from '@/card/stores/store-types'
import type { RuleSetId } from '@/lib/sheet-data'

const seedKey = 'p10_preinstalled_packs'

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
  return [...store.getState().batches.values()].filter(batch => batch.packageId === HOPE_PACKAGE)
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
      name: '《匕首之心：希望与恐惧》玩家资源',
      fileName: HOPE_PUBLICATION + '.pbres',
      publicationId: HOPE_PUBLICATION,
      version: '1.2.0',
      cardCount: 356,
      isSystemBatch: false,
      disabled: false,
      sourceKind: 'archive',
    })
    expect(batch.cardIds).toHaveLength(356)
    expect(store.getState().loadCardsByRuleSetAndType('daggerheart', CardType.Profession)
      .filter(card => card.batchId === batch.id)).toHaveLength(4)
    expect(store.getState().loadCardsByRuleSetAndType('rhodes-island', CardType.Profession)
      .filter(card => card.batchId === batch.id)).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem(seedKey)!)).toContain('01a0892f-0e0d-775c-9c85-990bd97c721f')
    const storedPayload = localStorage.getItem(`${STORAGE_KEYS.BATCH_PREFIX}${batch.id}`)!
    expect(storedPayload).not.toBeNull()
    expect(store.getState().getBatchManagementRows().find(row => row.id === batch.id)?.storageSize)
      .toBe(new TextEncoder().encode(storedPayload).length)
  })

  it("keeps the base library usable if the local chunk fails, then retries on restart", async () => {
    const bundled = await import("@/card/market/bundled")
    vi.spyOn(bundled, "readBundledHopeFear").mockRejectedValueOnce(new Error("chunk unavailable"))
    vi.spyOn(console, "error").mockImplementation(() => {})
    const first = makeStore()
    expect((await first.getState().initializeSystem()).initialized).toBe(true)
    expect(first.getState().batches.has(BUILTIN_BATCH_ID)).toBe(true)
    expect(hopeFearBatches(first)).toHaveLength(0)
    expect(localStorage.getItem(seedKey)).toBeNull()
    const next = makeStore()
    await next.getState().initializeSystem()
    expect(hopeFearBatches(next)).toHaveLength(1)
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
    expect(JSON.parse(localStorage.getItem(seedKey)!)).toContain('01a0892f-0e0d-775c-9c85-990bd97c721f')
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
    expect(JSON.parse(localStorage.getItem(seedKey)!)).toContain('01a0892f-0e0d-775c-9c85-990bd97c721f')
  })

  it('never lists the preinstalled Daggerheart cards in Rhodes Island pickers', async () => {
    const store = makeStore('rhodes-island')
    await store.getState().initializeSystem()
    expect(hopeFearBatches(store)).toHaveLength(0)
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
    expect(hopeFearBatches(reloaded)[0].equipment?.weapons).toHaveLength(124)
    expect(hopeFearBatches(reloaded)[0].equipment?.armor).toHaveLength(35)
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
    expect(hopeFearBatches(store)[0].packageId).toBe("01a0892f-0e0d-775c-9c85-990bd97c721f")
  } finally {
    localStorage.clear()
  }
})

describe("PbDH player resources", () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    vi.spyOn(console, "log").mockImplementation(() => {})
  })
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks() })

  it("assigns the published casting traits for every offline subclass tier", async () => {
    const store = makeStore()
    await store.getState().initializeSystem()
    const expected = {
      "moon": "instinct", "hedge": "knowledge",
      "pact-of-the-wrathful": "presence", "pact-of-the-endless": "presence",
      "executioners-guild": "agility", "poisoners-guild": "knowledge",
      "martial-artist": null, "juggernaut": null,
    }
    const [batch] = hopeFearBatches(store)
    for (const [id, trait] of Object.entries(expected)) {
      const cards = batch.cardIds.map(key => store.getState().cards.get(key)!)
        .filter(card => card.type === "subclass" && card.id.startsWith(id + "-"))
      expect(cards).toHaveLength(3)
      for (const card of cards) {
        const prev = createDefaultSheetData()
        const next = createDefaultSheetData()
        next.cards[1] = card
        const result = syncSubclassSpellcasting(next, prev)
        expect(Object.entries(result).filter(([,v]) => v?.spellcasting).map(([k]) => k)).toEqual(trait ? [trait] : [])
      }
    }
  })

  it("installs mixed core templates and independent packs with the same resource IDs", async () => {
    const store = makeStore()
    await store.getState().initializeSystem()
    const rows = [
      ["职业", { 生命点: "6", 闪避值: "9", 领域: ["火", "冰"], 特性: [] }],
      ["子职业", { 主职: "试验职业", 等级: "基础", 施法属性: "知识或本能", 特性: [] }],
      ["种族", { 特性: [{ 特性名称: "重击", 特性描述: "命中" }] }],
      ["社群", { 特性: { 特性名称: "", 特性描述: "" } }],
      ["领域卡", { 等级: "1", 领域: "火", 回想: "0", 属性: "法术" }],
      ["武器", { 位阶: "1", 类型: "主武器", 伤害: "1d6", 特性名称: "测试效果" }],
      ["护甲", { 位阶: "1", 护甲值: "2", 重度伤害阈值: "6", 严重伤害阈值: "12" }],
      ...["敌人","环境","物品","自由","玩家卡","寻望物资","罗德岛子职","未来模板"].map(name=>[name,{内容:[{文字:"保留内容"}]}] as const),
    ] as const
    for (const n of [1,2]) {
      const doc = {
        ...fixture, package: {...fixture.package, id: "test-"+n, name: "合成包"+n},
        resources: rows.map(([id, fields], i) => ({ ...fixture.resources[0],
          id: i===3 ? "resource-2-1" : "resource-"+i,
          template: {id, version:"1.1.0"}, data: {名称:"试验"+id, ...fields},
        })),
      } as ResourcePackageLogicalDocument
      const pack = convert(doc, new Map())
      expect(pack.data.subclass?.[0].施法).toBe("知识或本能")
      expect(pack.data.variant?.[0].效果).toContain("1d6")
      expect(pack.equipment.weapons).toHaveLength(1)
      expect(pack.equipment.armor).toHaveLength(1)
      const result = await store.getState().importCards(pack.data, n+".pbres", { requireProfessions:true, equipment:pack.equipment })
      expect(result.errors).toEqual([])
      expect(result.imported).toBe(rows.length)
    }
  })
})
