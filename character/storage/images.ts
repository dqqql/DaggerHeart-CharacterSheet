import { observedArchiveKey, assertArchiveCurrent, writeVerified } from "./commit"
import type { Table } from "dexie"

const fields = ["characterImage", "companionImage"] as const
type Field = typeof fields[number]
type Asset = { key: string; archive: string; field: Field; url: string }
type ImageFields = Partial<Record<Field, string>> & { imageAssets?: Partial<Record<Field, string>> }

// The archive API and pagehide flush are synchronous. Warm this small index
// before opening a sheet, then reuse committed references on ordinary edits.
const cache = new Map<string, Asset>()
// A fresh upload can exceed localStorage quota even as a temporary write.
// Keep it visible to immediate switches and duplicates while Dexie commits.
const uploads = new Map<string, Partial<Record<Field, string>>>()
let database: Promise<Table<Asset, string>> | undefined
function images() {
  return database ??= import("dexie").then(({ default: Dexie }) => {
    const db = new Dexie("dh-character-images")
    db.version(1).stores({ images: "key, archive" })
    return db.table<Asset, string>("images")
  })
}

let pending = Promise.resolve()
export function flushImageWrites() { return pending }

function enqueue(job: () => Promise<void>) {
  pending = pending.then(job).catch(error => console.error("Character image storage failed", error))
  return pending
}

export function assertImagesSaved(key: string) {
  assertArchiveCurrent(key)
  if (uploads.has(key)) throw new Error("图片尚未保存，请稍后重试")
}

// Imports and copies must not publish their index until both images are durable.
// Each archive owns its references, so removing a copy cannot affect its source.
export async function stageImages<T>(key: string, data: ImageFields, commit: () => T) {
  await flushImageWrites()
  const staged: Asset[] = []
  if (typeof indexedDB !== "undefined") {
    for (const field of fields) {
      if (inline(data, field)) {
        staged.push({ archive: key, field, key: crypto.randomUUID(), url: data[field]! })
      }
    }
  }
  if (staged.length === 0) return commit()
  const table = await images()
  await table.db.transaction("rw", table, async () => {
    await table.bulkPut(staged)
    for (const asset of staged) {
      if ((await table.get(asset.key))?.url !== asset.url) throw new Error("图片校验失败")
    }
  })
  for (const asset of staged) cache.set(asset.key, asset)
  try {
    return commit()
  } catch (error) {
    for (const asset of staged) cache.delete(asset.key)
    await table.bulkDelete(staged.map(asset => asset.key))
    throw error
  }
}

function readArchive(key: string): ImageFields | null {
  const raw = localStorage.getItem(key)
  return raw ? JSON.parse(raw) : null
}

// Another tab may publish an image after this tab has warmed its cache.
export async function warmArchiveImages(key: string) {
  if (typeof indexedDB === "undefined") return
  const refs = readArchive(key)?.imageAssets
  if (!refs) return
  for (const field of fields) {
    const ref = refs[field]
    if (!ref || cache.has(ref)) continue
    const asset = await (await images()).get(ref)
    if (asset?.archive === key && asset.field === field) cache.set(ref, asset)
  }
}

export function hydrateImages(key: string, record: ImageFields) {
  const unresolved: Partial<Record<Field, string>> = {}
  for (const field of fields) {
    const ref = record.imageAssets?.[field]
    if (!ref) continue
    const asset = cache.get(ref)
    if (asset?.archive !== key || asset.field !== field) {
      console.warn(`[CharacterImages] Missing image asset ${ref} for ${key}.${field}; loading character without image`)
      if (!record[field]) {
        record[field] = ""
        unresolved[field] = ref
      }
      continue
    }
    record[field] = asset.url
  }
  Object.assign(record, currentUpload(key))
  if (Object.keys(unresolved).length) record.imageAssets = unresolved
  else delete record.imageAssets
}

function project(key: string, record: ImageFields) {
  for (const asset of cache.values()) {
    if (asset.archive !== key || record[asset.field] !== asset.url) continue
    record[asset.field] = ""
    record.imageAssets ??= {}
    record.imageAssets[asset.field] = asset.key
  }
}

function inline(record: ImageFields, field: Field) {
  return typeof record[field] === "string" && record[field].startsWith("data:image/")
}

const uploadVersions = new WeakMap<object, string | null>()
function currentUpload(key: string) {
  const upload = uploads.get(key)
  if (upload && uploadVersions.get(upload) !== localStorage.getItem(key)) {
    // A local metadata rename advances the opened version without replacing
    // the image. A foreign edit must never inherit this tab's pending upload.
    if (observedArchiveKey() === key) {
      try {
        assertArchiveCurrent(key)
        uploadVersions.set(upload, localStorage.getItem(key))
        return upload
      } catch { /* stale */ }
    }
    uploads.delete(key)
    return
  }
  return upload
}

async function reconcile(key: string) {
  const table = await images()
  const before = localStorage.getItem(key)
  const record = readArchive(key)
  const upload = currentUpload(key)
  if (record) {
    Object.assign(record, upload)
    for (const field of fields) {
      if (!inline(record, field)) continue
      const asset = { archive: key, field, key: crypto.randomUUID(), url: record[field]! }
      await table.put(asset)
      cache.set(asset.key, asset)
    }
    // An edit, archive switch or deletion may have raced the IDB transaction.
    // Only replace matching images in the latest persisted version.
    const latest = readArchive(key)
    if (latest && currentUpload(key) === upload &&
        (upload || (before === localStorage.getItem(key) && fields.some(field => inline(latest, field))))) {
      Object.assign(latest, upload)
      project(key, latest)
      writeVerified(key, latest)
      uploads.delete(key)
    }
  }
  const live = Object.values(readArchive(key)?.imageAssets ?? {})
  const stale = [...cache.values()].filter(a => a.archive === key && !live.includes(a.key))
  if (stale.length) {
    await table.bulkDelete(stale.map(a => a.key))
    for (const asset of stale) cache.delete(asset.key)
  }
}

export function writeArchive(key: string, record: ImageFields) {
  // An empty placeholder for an unresolved image is not a deletion. Only
  // carry a reference that still belongs to this exact archive and field.
  const unresolved = record.imageAssets
  delete record.imageAssets
  if (unresolved) {
    const existing = readArchive(key)?.imageAssets
    for (const field of fields) {
      const ref = unresolved[field]
      if (ref && !record[field] && existing?.[field] === ref) {
        record.imageAssets ??= {}
        record.imageAssets[field] = ref
      }
    }
  }
  project(key, record)
  if (typeof indexedDB === "undefined") {
    writeVerified(key, record)
    return
  }
  if (fields.some(field => inline(record, field))) {
    const previous = readArchive(key)
    const upload: Partial<Record<Field, string>> = {}
    for (const field of fields) {
      if (!inline(record, field)) continue
      upload[field] = record[field]
      record[field] = previous?.[field] ?? ""
      const prior = previous?.imageAssets?.[field]
      if (prior) {
        record.imageAssets ??= {}
        record.imageAssets[field] = prior
      }
    }
    writeVerified(key, record)
    uploadVersions.set(upload, localStorage.getItem(key))
    uploads.set(key, upload)
    enqueue(async () => {
      if (uploads.get(key) !== upload) return
      try { await reconcile(key) }
      catch (error) {
        // Restricted browser storage can disable IndexedDB after startup.
        const latest = readArchive(key)
        if (latest && currentUpload(key) === upload) {
          for (const field of fields) if (upload[field]) delete latest.imageAssets?.[field]
          writeVerified(key, Object.assign(latest, upload))
          uploads.delete(key)
        }
        if (uploads.get(key) === upload) throw error
      }
    })
    return
  }
  writeVerified(key, record)
  uploads.delete(key)
  if ([...cache.values()].some(a => a.archive === key && record.imageAssets?.[a.field] !== a.key)) {
    enqueue(() => reconcile(key))
  }
}

export function removeArchive(key: string) {
  localStorage.removeItem(key)
  uploads.delete(key)
  if (typeof indexedDB !== "undefined") enqueue(() => reconcile(key))
}

export function prepareImages(prefix: string) {
  if (typeof indexedDB === "undefined") return
  return enqueue(async () => {
    const assets = await (await images()).toArray()
    cache.clear()
    const keys = new Set<string>()
    for (const asset of assets) {
      if (!asset.archive.startsWith(prefix)) continue
      cache.set(asset.key, asset)
      keys.add(asset.archive)
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key !== prefix + "list" && key?.startsWith(prefix) && localStorage.getItem(key)?.includes("data:image/")) keys.add(key)
    }
    for (const key of keys) {
      try { await reconcile(key) }
      catch (error) { console.error("Image migration failed for", key, error) }
    }
  })
}
