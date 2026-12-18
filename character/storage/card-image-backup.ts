import { typedRaster } from "@/lib/raster-blob"
import { officialKey } from "./card-references"
import type { StandardCard } from "@/card/card-types"
import { CardSource } from "@/card/card-types"
import type { SheetData } from "@/lib/sheet-data"
import { db, isIndexedDBAvailable } from "@/card/stores/image-service/database"

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_BACKUP_BYTES = 18 * 1024 * 1024
const raster = /^image\/(png|webp|jpeg|gif)$/i

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function mapCards(data: SheetData, mapper: (card: StandardCard) => Promise<StandardCard>) {
  async function convert(card: StandardCard): Promise<StandardCard> {
    const { originalCard, ...visible } = await mapper(card)
    return { ...visible, ...(originalCard ? { originalCard: await mapper(originalCard) } : {}) }
  }
  const cards: StandardCard[] = []
  const inventory: StandardCard[] = []
  for (const card of data.cards) cards.push(await convert(card))
  for (const card of data.inventory_cards ?? []) inventory.push(await convert(card))
  return { cards, ...(data.inventory_cards ? { inventory_cards: inventory } : {}) }
}

// Attach local card images once per resource, not once per held instance.
// The archive importer moves the attachment out of localStorage before saving.
export async function exportCardImageAttachments(data: SheetData): Promise<SheetData> {
  if (data.ruleSetId !== "daggerheart") return data
  // A live object URL cannot be reopened in a new session. Never fetch arbitrary
  // remote addresses from an imported archive while preparing a recovery file.
  async function portableImage(url?: string) {
    if (!url?.startsWith("blob:")) return url
    try {
      const image = await (await fetch(url)).blob()
      if (raster.test(image.type) && image.size <= MAX_IMAGE_BYTES) return await blobToDataUrl(image)
    } catch { /* Expired URL. Keep the character and its text. */ }
    return ""
  }
  data = { ...data }
  for (const key of ["characterImage", "companionImage"] as const) {
    if (data[key]) data[key] = await portableImage(data[key])
  }
  const indexed = isIndexedDBAvailable()
  const assets: Record<string, string> = {}
  const ids = new Map<string, string>()
  let total = 0
  const cards = await mapCards(data, async card => {
    if (card.imageUrl?.startsWith("blob:")) card = { ...card, imageUrl: await portableImage(card.imageUrl) }
    if (!indexed) return card
    const ext = card as StandardCard & { batchId?: string; source?: CardSource }
    const table = ext.source === CardSource.BUILTIN && !card.editedInSheet && !card.packageImageKey
      ? db.officialImages : card.hasLocalImage && !card.packageImageKey && !ext.batchId
        ? db.editorImages : db.images
    const source = card.packageImageKey || (ext.source === CardSource.BUILTIN && !card.editedInSheet || card.hasLocalImage ? card.id : "")
    if (!source || !card.name) return card
    const saved = table === db.officialImages ? officialKey(card) : undefined
    const lookup = table.name + ":" + (saved || source)
    let key = ids.get(lookup)
    if (!key) {
      try {
        const image = (saved && await table.get(saved)) || await table.get(source)
        if (!image || image.size > MAX_IMAGE_BYTES || total + image.size > MAX_BACKUP_BYTES) return card
        const blob = await typedRaster(image.blob)
        if (!raster.test(blob.type)) return card
        key = "img-" + ids.size
        assets[key] = await blobToDataUrl(blob)
        total += image.size
        ids.set(lookup, key)
      } catch {
        return card // Old/missing images never block text export.
      }
    }
    return { ...card, officialImageKey: undefined, packageImageKey: key, hasLocalImage: true }
  })
  return { ...data, ...cards, ...(Object.keys(assets).length ? { cardImages: assets } : {}) }
}

export async function importCardImageAttachments<T>(data: SheetData, commit: (data: SheetData) => Promise<T>): Promise<T> {
  const { cardImages, ...clean } = data
  if (!cardImages || typeof cardImages !== "object" || Array.isArray(cardImages)) return commit(clean)
  const staged = new Map<string, string>()
  const records: import("@/card/stores/image-service/database").ImageRecord[] = []
  let total = 0
  const cards = await mapCards(clean, async card => {
    const key = card.packageImageKey
    if (!key || !/^img-\d+$/.test(key)) return card
    const encoded = Object.hasOwn(cardImages, key) ? cardImages[key] : undefined
    const m = typeof encoded === "string" ? /^data:(image\/(?:png|webp|jpeg|gif));base64,([\w+/=]+)$/i.exec(encoded) : null
    if (!m || !isIndexedDBAvailable()) return { ...card, packageImageKey: undefined, hasLocalImage: false }
    let stored = staged.get(key)
    if (!stored) {
      if (m[2].length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4) throw Error("角色卡附件图片过大")
      const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))
      total += bytes.byteLength
      if (total > MAX_BACKUP_BYTES) throw Error("角色卡附件图片超过容量上限")
      stored = "held:" + crypto.randomUUID()
      staged.set(key, stored)
      records.push({ key: stored, blob: new Blob([bytes], { type: m[1] }), mimeType: m[1], size: bytes.length, createdAt: Date.now() })
    }
    return { ...card, packageImageKey: stored, hasLocalImage: true }
  })
  if (records.length) await db.transaction("rw", db.images, () => db.images.bulkAdd(records))
  try {
    return await commit({ ...clean, ...cards })
  } catch (error) {
    if (records.length) await db.images.bulkDelete(records.map(record => record.key)).catch(() => undefined)
    throw error
  }
}
