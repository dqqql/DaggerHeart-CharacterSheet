import { db } from "@/card/stores/image-service/database"
import JSZip from 'jszip'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { type ImportData } from '@/card/card-types'
import { useUnifiedCardStore } from '@/card/stores/unified-card-store'
import { DhcbImportError, importDhcbCardPackage } from '@/card/utils/dhcb-importer'

vi.mock("@/card/stores/image-service/database", async importOriginal => {
  const actual = await importOriginal<typeof import("@/card/stores/image-service/database")>()
  const { indexedDB, IDBKeyRange } = await import("fake-indexeddb")
  return { ...actual, db: new actual.CardImageDB({ indexedDB, IDBKeyRange }), isIndexedDBAvailable: () => true }
})

function resetStoreState() {
  useUnifiedCardStore.setState({
    cards: new Map(),
    batches: new Map(),
    cardsByType: new Map(),
    aggregatedCustomFields: {},
    aggregatedVariantTypes: {},
    cacheValid: false,
    initialized: true,
    index: {
      batches: {},
      totalCards: 0,
      totalBatches: 0,
      lastUpdate: new Date().toISOString(),
    },
  })
}

function createPackageImportData(): ImportData {
  return {
    name: 'Package import test',
    customFieldDefinitions: {
      professions: ['守夜人'],
      domains: ['火焰', '暗影'],
    },
    profession: [
      {
        id: 'card-1',
        名称: '守夜人',
        简介: '测试职业',
        领域1: '火焰',
        领域2: '暗影',
        起始生命: 6,
        起始闪避: 1,
        起始物品: '测试物品',
        希望特性: '希望特性',
        职业特性: '职业特性',
      },
    ],
  }
}

async function createDhcbFile(importData: ImportData, imageNames: string[] = ['card-1.png']) {
  const zip = new JSZip()
  zip.file('cards.json', JSON.stringify(importData))

  imageNames.forEach((imageName) => {
    zip.file(`images/${imageName}`, new Uint8Array([1, 2, 3]))
  })

  const blob = await zip.generateAsync({ type: 'blob' })
  return new File([blob], 'package.dhcb', { type: 'application/zip' })
}

describe('importDhcbCardPackage failure layering', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    resetStoreState()
  })

  it('surfaces validation errors and warnings without collapsing them into image errors', async () => {
    const file = await createDhcbFile(createPackageImportData())
    const store = useUnifiedCardStore.getState()

    vi.spyOn(store, 'importCards').mockResolvedValue({
      success: false,
      imported: 0,
      errors: ['duplicate id'],
      warnings: ['normalized warning'],
      batchId: '',
    })

    await expect(importDhcbCardPackage(file)).rejects.toMatchObject({
      validationErrors: ['duplicate id'],
      warnings: ['normalized warning'],
      imageErrors: [],
    })
  })

  it('rejects orphan images before importing or writing a batch', async () => {
    const file = await createDhcbFile(createPackageImportData(), ['orphan.png'])
    const store = useUnifiedCardStore.getState()
    const importSpy = vi.spyOn(store, 'importCards')
    await expect(importDhcbCardPackage(file)).rejects.toMatchObject({
      validationErrors: [],
      imageErrors: [expect.stringContaining('orphan.png')],
    })
    expect(importSpy).not.toHaveBeenCalled()
    expect(useUnifiedCardStore.getState().batches.size).toBe(0)
  })

  it('leaves the index and cards unchanged if IndexedDB staging fails', async () => {
    const file = await createDhcbFile(createPackageImportData())
    vi.spyOn(db.images, 'bulkAdd').mockRejectedValueOnce(new Error('indexeddb unavailable'))
    await expect(importDhcbCardPackage(file)).rejects.toMatchObject({
      validationErrors: [expect.stringContaining('indexeddb unavailable')],
    })
    expect(useUnifiedCardStore.getState().batches.size).toBe(0)
    expect(useUnifiedCardStore.getState().cards.size).toBe(0)
  })

})
