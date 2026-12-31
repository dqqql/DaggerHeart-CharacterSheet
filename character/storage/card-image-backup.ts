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

export class BackupCancelled extends Error {}

// Attach local card images once per resource, not once per held instance.
// The archive importer moves the attachment out of localStorage before saving.
export async function exportCardImageAttachments(data: SheetData): Promise<SheetData> {
  if (data.ruleSetId !== "daggerheart") return data
  // A live object URL cannot be reopened in a new session. Never fetch arbitrary
  // remote addresses from an imported archive while preparing a recovery file.
  const missing = new Set<string>()
  function omit(card: StandardCard, reason: string) {
    missing.add(card.name + "（" + reason + "）")
    return { ...card, packageImageKey: undefined, officialImageKey: undefined, hasLocalImage: false }
  }
  async function portableImage(url: string, label: string) {
    if (!url?.startsWith("blob:")) return url
    try {
      const image = await (await fetch(url)).blob()
      if (raster.test(image.type) && image.size <= MAX_IMAGE_BYTES) return await blobToDataUrl(image)
    } catch { /* Expired URL. Keep the character and its text. */ }
    missing.add(label + "（图片失效或过大）")
    return ""
  }
  data = { ...data }
  delete data.cardImages
  for (const key of ["characterImage", "companionImage"] as const) {
    if (data[key]) data[key] = await portableImage(data[key], key === "characterImage" ? "角色头像" : "伙伴头像")
  }
  const indexed = isIndexedDBAvailable()
  const assets: Record<string, string> = {}
  const ids = new Map<string, string>()
  let total = 0
  const cards = await mapCards(data, async card => {
    if (card.imageUrl?.startsWith("blob:")) card = { ...card, imageUrl: await portableImage(card.imageUrl, card.name) }
    const ext = card as StandardCard & { batchId?: string; source?: CardSource }
    const table = ext.source === CardSource.BUILTIN && !card.editedInSheet && !card.packageImageKey
      ? db.officialImages : db.images
    const source = card.packageImageKey || (ext.source === CardSource.BUILTIN && !card.editedInSheet || card.hasLocalImage ? card.id : "")
    if (!source || !card.name) return card
    // Built-in text cards have an official key even when no artwork was installed.
    const required = !!card.packageImageKey || !!card.hasLocalImage
    if (!indexed) return required ? omit(card, "无法读取本地图片") : card
    const saved = table === db.officialImages ? officialKey(card) : undefined
    const lookup = table.name + ":" + (saved || source)
    let key = ids.get(lookup)
    if (!key) {
      try {
        const image = (saved && await table.get(saved)) || await table.get(source)
        if (!image) return required ? omit(card, "找不到本地图片") : card
        if (image.blob.size > MAX_IMAGE_BYTES) return omit(card, "单张超过 5 MiB")
        if (total + image.blob.size > MAX_BACKUP_BYTES) return omit(card, "累计超过 18 MiB")
        const blob = await typedRaster(image.blob)
        if (!raster.test(blob.type)) return omit(card, "图片格式不支持")
        key = "img-" + ids.size
        assets[key] = await blobToDataUrl(blob)
        total += blob.size
        ids.set(lookup, key)
      } catch {
        return omit(card, "图片读取失败")
      }
    }
    return { ...card, officialImageKey: undefined, packageImageKey: key, hasLocalImage: true }
  })
  if (missing.size) {
    const message = [
      "以下图片无法写入角色备份，换设备回导时将缺失。原存档不会改变。",
      ...missing,
      "确定要保留文字和其余图片，继续导出吗？",
    ].join("\n")
    if (!window.confirm(message)) throw new BackupCancelled("已取消导出")
  }
  return { ...data, ...cards, ...(Object.keys(assets).length ? { cardImages: assets } : {}) }
}

export async function importCardImageAttachments<T>(data: SheetData, commit: (data: SheetData) => Promise<T>): Promise<T> {
  const { cardImages, ...clean } = data
  const assets: Record<string, string> = cardImages && typeof cardImages === "object" && !Array.isArray(cardImages) ? cardImages : {}
  const missing = new Set<string>()
  function omit(card: StandardCard, reason: string) {
    missing.add((card.name || card.id) + "（" + reason + "）")
    return { ...card, packageImageKey: undefined, hasLocalImage: false }
  }
  const staged = new Map<string, string>()
  const records: import("@/card/stores/image-service/database").ImageRecord[] = []
  let total = 0
  const cards = await mapCards(clean, async card => {
    const key = card.packageImageKey
    if (!key || !/^img-\d+$/.test(key)) return card
    const encoded = Object.hasOwn(assets, key) ? assets[key] : undefined
    const m = typeof encoded === "string" ? /^data:(image\/(?:png|webp|jpeg|gif));base64,([\w+/=]+)$/i.exec(encoded) : null
    if (!m) return omit(card, "图片附件缺失或格式错误")
    if (!isIndexedDBAvailable()) return omit(card, "浏览器暂时无法保存图片")
    let stored = staged.get(key)
    if (!stored) {
      if (m[2].length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 4) throw Error("角色卡附件图片过大")
      let decoded: string
      try { decoded = atob(m[2]) } catch { return omit(card, "图片附件格式错误") }
      if (!decoded) return omit(card, "图片附件为空")
      const bytes = Uint8Array.from(decoded, c => c.charCodeAt(0))
      total += bytes.byteLength
      if (total > MAX_BACKUP_BYTES) throw Error("角色卡附件图片超过容量上限")
      stored = "held:" + crypto.randomUUID()
      staged.set(key, stored)
      records.push({ key: stored, blob: new Blob([bytes], { type: m[1] }), mimeType: m[1], size: bytes.length, createdAt: Date.now() })
    }
    return { ...card, packageImageKey: stored, hasLocalImage: true }
  })
  if (missing.size && !window.confirm([
    "以下卡图无法导入，继续后仅保留这些卡牌的文字。",
    ...missing,
    "如果选择了覆盖，原存档将被替换。是否继续导入？",
  ].join("\n"))) throw new BackupCancelled("已取消导入，原存档未改变。")
  if (records.length) await db.transaction("rw", db.images, () => db.images.bulkAdd(records))
  try {
    return await commit({ ...clean, ...cards })
  } catch (error) {
    if (records.length) await db.images.bulkDelete(records.map(record => record.key)).catch(() => undefined)
    throw error
  }
}
