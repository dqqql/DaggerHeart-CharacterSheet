import { db } from "./image-service/database"
import { STORAGE_KEYS, type BatchData, type BatchInfo, type CustomCardIndex, type UnifiedCardState } from "./store-types"
import type { StandardCard } from "../card-types"

export interface PackageInstallOptions {
  images?: Map<string, Blob>
  replaceBatchId?: string
  replacement?: BatchInfo
}

export function findPackageConflicts(state: Pick<UnifiedCardState, "batches" | "cards">,
  incoming: StandardCard[], packageId?: string, replacing?: string) {
  const errors: string[] = []
  const owners = [...state.batches.values()].filter(batch => batch.id !== replacing)
  if (packageId) {
    for (const batch of owners.filter(batch => batch.packageId === packageId)) {
      errors.push(`卡包 ID「${packageId}」已属于「${batch.name}」。请确认是否替换该包。`)
    }
  }
  const seen = new Set<string>()
  for (const card of incoming) {
    if (seen.has(card.id)) errors.push(`卡牌「${card.name}」的 ID「${card.id}」在本文件内重复。`)
    seen.add(card.id)
    // Use all batches (including disabled), not just the UI's active cards.
    const owner = owners.find(batch => batch.cardIds.includes(card.id))
    const loaded = state.cards.get(card.id)
    const unowned = loaded && loaded.batchId !== replacing
    if (owner || unowned) {
      errors.push(`卡牌「${card.name}」的 ID「${card.id}」与「${owner?.name ?? "现有卡库"}」冲突。请改 ID 或明确替换原卡包。`)
    }
  }
  return errors
}

export async function stagePackageImages(batchId: string, cards: StandardCard[], images?: Map<string, Blob>) {
  const ids = new Set(cards.map(card => card.id))
  const keys = new Map<string, string>()
  if (!images?.size) return keys
  const records = [...images].map(([id, blob]) => {
    if (!ids.has(id)) throw new Error(`图片 ${id} 找不到对应的卡牌。`)
    const key = `pack:${batchId}:${id}`
    keys.set(id, key)
    return { key, blob, size: blob.size, mimeType: blob.type, createdAt: Date.now() }
  })
  await db.transaction("rw", db.images, () => db.images.bulkAdd(records))
  return keys
}

export function persistPackageChange(index: CustomCardIndex, batch?: BatchData, retiredId?: string) {
  const indexBefore = localStorage.getItem(STORAGE_KEYS.INDEX)
  const newKey = batch && STORAGE_KEYS.BATCH_PREFIX + batch.metadata.id
  // Never overwrite the previous package payload. The index is the commit point.
  if (newKey && localStorage.getItem(newKey) !== null) throw new Error("卡包批次 ID 冲突，请重试")
  try {
    if (newKey) localStorage.setItem(newKey, JSON.stringify(batch))
    if (localStorage.getItem(STORAGE_KEYS.INDEX) !== indexBefore) throw new Error("卡库在其他标签页发生变更，请刷新后重试")
    localStorage.setItem(STORAGE_KEYS.INDEX, JSON.stringify(index))
  } catch (error) {
    if (newKey) localStorage.removeItem(newKey)
    throw error
  }
  if (retiredId) {
    try { localStorage.removeItem(STORAGE_KEYS.BATCH_PREFIX + retiredId) }
    catch { /* The index already committed. Retaining an orphan is safe. */ }
  }
}

// Archived characters (including trash) may still refer to the previous IDB
// key. Keep all legacy unversioned images, as old exports did not distinguish
// ownership. On damaged records, keep images rather than risk data loss.
export async function cleanupPackageImages(keys: string[], options: { force?: boolean } = {}) {
  if (!keys.length) return
  try {
    const live = new Set<string>()
    if (!options.force) {
      const { useSheetStore } = await import("@/lib/sheet-store")
      const sheet = useSheetStore.getState().sheetData
      const collect = (card?: StandardCard): void => {
        if (card?.packageImageKey) live.add(card.packageImageKey)
        if (card?.originalCard?.packageImageKey) live.add(card.originalCard.packageImageKey)
      }
      ;[...sheet.cards, ...(sheet.inventory_cards ?? [])].forEach(collect)
      const records = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(
        (key): key is string => !!key && (key.startsWith("dh_character_") || ["charactersheet_data", "persistentFormData"].includes(key)),
      )
      for (const key of records) {
        const record = JSON.parse(localStorage.getItem(key) ?? "null")
        if (!record) continue
        ;[...(record.cards ?? []), ...(record.inventory_cards ?? [])].forEach(collect)
      }
    }
    const released = keys.filter(key => options.force || (key.startsWith("pack:") && !live.has(key)))
    if (released.length) await db.images.bulkDelete(released)
  } catch (error) {
    console.warn("[Card Images] Keeping image records after a failed reference check", error)
  }
}
