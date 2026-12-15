import JSZip from "jszip"
import type { ImportData, StandardCard } from "@/card/card-types"
import { useUnifiedCardStore } from "@/card/stores/unified-card-store"
import type { PackageInstallOptions } from "@/card/stores/package-transaction"
import { findOfficialImagePackManifestPath, OFFICIAL_IMAGE_PACK_TYPE } from "@/lib/official-image-pack"

export interface DhcbImportResult {
  batchId: string
  totalCards: number
  imageCount: number
  validationErrors: string[]
  warnings?: string[]
  imageErrors?: string[]
}

export class DhcbImportError extends Error {
  validationErrors: string[]
  warnings: string[]
  imageErrors: string[]

  constructor(
    message: string,
    options?: {
      validationErrors?: string[]
      warnings?: string[]
      imageErrors?: string[]
    }
  ) {
    super(message)
    this.name = 'DhcbImportError'
    this.validationErrors = options?.validationErrors ?? []
    this.warnings = options?.warnings ?? []
    this.imageErrors = options?.imageErrors ?? []
  }
}

export const cardGroups = ["profession", "ancestry", "community", "subclass", "domain", "variant"] as const
export type PackageData = ImportData & { cards?: StandardCard[] }

export function listPackageIds(data: PackageData) {
  if (!data || typeof data !== "object") return []
  return [...cardGroups.flatMap(group => (Array.isArray(data[group]) ? data[group] : []).map(card => card?.id)),
    ...(Array.isArray(data.cards) ? data.cards.map(card => card?.id) : [])].filter(id => typeof id === "string")
}

export async function readCardPackage(file: File): Promise<
  { kind: "cards"; data: PackageData; images: Map<string, Blob> } | { kind: "official"; file: File }
> {
  if (/\.json$/i.test(file.name)) {
    return { kind: "cards", data: JSON.parse(await file.text()), images: new Map() }
  }
  const zip = await JSZip.loadAsync(file)
  const manifestPath = findOfficialImagePackManifestPath(zip)
  if (manifestPath) {
    const manifest = JSON.parse(await zip.file(manifestPath)!.async("text"))
    if (manifest?.type === OFFICIAL_IMAGE_PACK_TYPE) return { kind: "official", file }
  }
  const cards = zip.file("cards.json")
  if (!cards) throw new DhcbImportError("无法识别压缩包：社区包须在根目录包含 cards.json，官方卡图包须包含有效的 manifest.json。")
  const data: PackageData = JSON.parse(await cards.async("text"))
  const ids = new Set(listPackageIds(data))
  const images = new Map<string, Blob>()
  const imageErrors: string[] = []
  for (const [path, entry] of Object.entries(zip.files)) {
    if (!path.startsWith("images/") || entry.dir) continue
    const match = /^images\/([^/]+)\.(webp|png|jpe?g|gif|svg)$/i.exec(path)
    if (!match) { imageErrors.push(`不支持的图片路径：${path}`); continue }
    const [, id, ext] = match
    if (!ids.has(id)) { imageErrors.push(`图片 ${path} 找不到对应卡牌 ${id}`); continue }
    if (images.has(id)) { imageErrors.push(`图片 ${path} 与同一 ID 的另一张图片重复。`); continue }
    const type = ["jpg", "jpeg"].includes(ext.toLowerCase()) ? "jpeg" : ext.toLowerCase() === "svg" ? "svg+xml" : ext.toLowerCase()
    images.set(id, new Blob([await entry.async("arraybuffer")], { type: `image/${type}` }))
  }
  if (imageErrors.length) throw new DhcbImportError("卡图与卡牌不匹配，未安装。", { imageErrors })
  return { kind: "cards", data, images }
}

export async function installCardPackage(data: PackageData, images: Map<string, Blob>, fileName: string, options?: PackageInstallOptions) {
  const store = useUnifiedCardStore.getState()
  const result = await store.importCards(data, fileName, { ...options, images })
  if (!result.success) {
    throw new DhcbImportError("卡包安装失败，未改动现有卡库。", {
      validationErrors: result.errors, warnings: result.warnings,
    })
  }
  return {
    batchId: result.batchId ?? "", totalCards: result.imported, imageCount: images.size,
    validationErrors: [], warnings: result.warnings,
  }
}

export async function importDhcbCardPackage(file: File): Promise<DhcbImportResult> {
  const parsed = await readCardPackage(file)
  if (parsed.kind === "official") throw new DhcbImportError("这是官方卡图包，请从官方卡图入口导入。")
  return installCardPackage(parsed.data, parsed.images, file.name)
}
