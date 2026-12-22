import type { SheetData } from "@/lib/sheet-data"

const imageFields = new Set(["characterImage", "companionImage", "cardImages", "imageAssets", "imageUrl",
  "packageImageKey", "officialImageKey", "hasLocalImage", "image", "imageData", "imageDataUrl"])

/** Keep the exported character JSON structure, excluding image data and local references. */
export function textOnlySheet(sheet: SheetData): SheetData {
  function clean(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(clean)
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !imageFields.has(key)).map(([key, item]) => [key, clean(item)]))
    if (typeof value === "string" && /^(?:data:image\/|blob:)/i.test(value)) return ""
    return value
  }
  return { ...clean(sheet) as SheetData, characterImage: "", companionImage: "" }
}

/** Images stay on this device, including when a union keeps two text versions. */
export function keepLocalImages(text: SheetData, local?: SheetData): SheetData {
  if (!local) return text
  function restore(target: unknown, source: unknown): unknown {
    if (Array.isArray(target)) {
      const originals = Array.isArray(source) ? source : []
      return target.map((value, index) => {
        const id = value && typeof value === "object" ? value.id : undefined
        const original = id ? (originals[index]?.id === id ? originals[index] : originals.find(item => item?.id === id)) : originals[index]
        return restore(value, original)
      })
    }
    if (target && typeof target === "object") {
      const from = source && typeof source === "object" ? source as Record<string, unknown> : {}
      const result = Object.fromEntries(Object.entries(target).map(([key, value]) => [key, restore(value, from[key])]))
      for (const key of imageFields) if (Object.hasOwn(from, key)) result[key] = from[key]
      return result
    }
    return target
  }
  return restore(text, local) as SheetData
}
