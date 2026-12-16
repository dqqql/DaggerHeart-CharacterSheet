import { replaceOfficialImages } from "@/lib/official-image-pack"
import { createArchive, deleteCharacterById, saveEditedCharacterById, trashCharacter } from "@/lib/multi-character-storage"
import { exportCardImageAttachments, importCardImageAttachments } from "@/character/storage/card-image-backup"

import { beforeEach, describe, expect, it, vi } from "vitest"
import JSZip from "jszip"
import { db } from "@/card/stores/image-service/database"
import { STORAGE_KEYS, useUnifiedCardStore } from "@/card/stores/unified-card-store"
import { installCardPackage, readCardPackage } from "@/card/utils/dhcb-importer"
import { cleanupPackageImages } from "@/card/stores/package-transaction"
import { createEmptyCard } from "@/card/card-types"
import type { ImportData } from "@/card/card-types"
import { holdCard, restoreHeldCard, reviseHeldCard, updateHeldCard } from "@/lib/held-card"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { validateAndProcessCharacterData } from "@/lib/character-data-validator"
import sample from "@/public/自定义卡包指南和示例/神州战役卡牌包.json"

vi.mock("@/card/stores/image-service/database", async importOriginal => {
  const actual = await importOriginal<typeof import("@/card/stores/image-service/database")>()
  const { indexedDB, IDBKeyRange } = await import("fake-indexeddb")
  return { ...actual, db: new actual.CardImageDB({ indexedDB, IDBKeyRange }), isIndexedDBAvailable: () => true }
})

const s = () => useUnifiedCardStore.getState()
const pack = (version: string, id = "demo-card"): ImportData => ({
  packageId: "synthetic.example",
  name: "测试包",
  author: "测试作者",
  version,
  domain: [{ id, 名称: "测试卡", 领域: "骸骨", 等级: 1, 属性: "能力", 回想: 0, 描述: version }],
})
const pictures = (val: string) => new Map([["demo-card", new Blob([val], { type: "image/png" })]])
const catalog = () => s().cards.get("demo-card")!
const install = (version: string, replacing?: string) =>
  installCardPackage(pack(version), pictures(version), "sample.zip", { replaceBatchId: replacing })

beforeEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  await db.images.clear()
  await db.officialImages.clear()
  useUnifiedCardStore.setState({
    initialized: true, batches: new Map(), cards: new Map(), index: { batches: {}, totalCards: 0, totalBatches: 0, lastUpdate: "" },
    cacheValid: false,
  })
})

describe("P4 held cards and atomic package changes", () => {
  it("B01 keeps exact originals and independent copies, including the P3 instance ID after edit/restoration", async () => {
    await install("1")
    const card = holdCard(catalog())
    const sameCatalogueId = holdCard(catalog())
    const revised = reviseHeldCard(card, { name: "私有版本", description: "手写描述", level: 2, recall: 3 })
    expect(revised).toMatchObject({
      instanceId: card.instanceId, editedInSheet: true, id: card.id,
      cardSelectDisplay: { item3: "RC.3", item4: "LV.2" },
    })
    expect(sameCatalogueId.instanceId).not.toBe(card.instanceId)
    expect(sameCatalogueId.name).toBe("测试卡")
    const sheet = createDefaultSheetData()
    sheet.cards[5] = revised
    const imported = validateAndProcessCharacterData(JSON.parse(JSON.stringify(sheet)), "html")
    expect(restoreHeldCard(imported.data!.cards[5]).name).toBe("测试卡")
    expect(catalog().description).toBe("1")
  })

  it("B03 leaves old text and old image keys readable after replacement or delete, including trash", async () => {
    const first = await install("1")
    const held = holdCard(catalog())
    const data = createDefaultSheetData()
    data.cards[5] = held
    localStorage.setItem("dh_character_trashed", JSON.stringify(data))
    await s().setBatchDisabled(first.batchId, true)
    const second = await install("2", first.batchId)
    expect(s().batches.get(second.batchId)?.disabled).toBe(true)
    expect(s().batches.has(first.batchId)).toBe(false)
    const beforeKey = held.packageImageKey!
    const newestKey = catalog().packageImageKey!
    expect(beforeKey).not.toBe(newestKey)
    expect((await db.images.get(beforeKey))?.size).toBe(1)
    const updated = updateHeldCard(held, catalog())
    expect(updated).toMatchObject({ description: "2", instanceId: held.instanceId, updatedFromLibrary: true })
    expect(restoreHeldCard(updated)).toMatchObject({ description: "1", packageImageKey: beforeKey })
    const edited = reviseHeldCard(updated, { name: "修改", description: "说明" })
    expect(restoreHeldCard(edited).description).toBe("1")
    expect(s().removeBatch(second.batchId)).toBe(true)
    await cleanupPackageImages([beforeKey, newestKey])
    expect(await db.images.get(newestKey)).toBeUndefined()
    expect(await db.images.get(beforeKey)).toBeDefined()
    expect(held.description).toBe("1")
  })

  it("B03 leaves the previous payload and image untouched if the install index cannot be written", async () => {
    const first = await install("1")
    const original = catalog()
    const before = localStorage.getItem(STORAGE_KEYS.INDEX)
    const native = localStorage
    vi.stubGlobal("localStorage", new Proxy(native, {
      get(target, property) {
        if (property === "setItem") return (key: string, value: string) => {
          if (key === STORAGE_KEYS.INDEX) throw new DOMException("no space", "QuotaExceededError")
          target.setItem(key, value)
        }
        const value = Reflect.get(target, property, target)
        return typeof value === "function" ? value.bind(target) : value
      },
    }))
    expect(await s().setBatchDisabled(first.batchId, true)).toBe(false)
    expect(s().batches.get(first.batchId)?.disabled).toBe(false)
    expect(s().index.batches[first.batchId].disabled).toBe(false)
    await expect(install("replacement", first.batchId)).rejects.toMatchObject({ validationErrors: ["no space"] })
    expect(catalog()).toBe(original)
    expect(localStorage.getItem(STORAGE_KEYS.INDEX)).toBe(before)
    expect(await db.images.count()).toBe(1)
    expect(s().batches.size).toBe(1)
  })

  it("clears the recall cost on private cards without changing a non-cost label", () => {
    const card = { ...createEmptyCard(), type: "variant", cardSelectDisplay: { item4: "RC.3" } }
    const changes = { name: "新名称", description: "", recall: undefined }
    expect(reviseHeldCard(card, changes).cardSelectDisplay?.item4).toBe("")
    card.cardSelectDisplay.item4 = "标签"
    expect(reviseHeldCard(card, changes).cardSelectDisplay?.item4).toBe("标签")
  })

  it("rejects stale imports, toggles and deletion when another page already changed the index", async () => {
    const first = await install("1")
    const other = JSON.stringify({ ...s().index, lastUpdate: "another page" })
    localStorage.setItem(STORAGE_KEYS.INDEX, other)
    await expect(install("2", first.batchId)).rejects.toMatchObject({
      validationErrors: [expect.stringContaining("其他标签页")],
    })
    expect(await s().setBatchDisabled(first.batchId, true)).toBe(false)
    expect(s().removeBatch(first.batchId)).toBe(false)
    expect(localStorage.getItem(STORAGE_KEYS.INDEX)).toBe(other)
    expect(catalog().description).toBe("1")
  })

  it("retains selected official images in trash and after updating a copy, including missing replacements", async () => {
    const source = { ...createEmptyCard(), name: "原版", id: "demo-card", source: "builtin" }
    const held = holdCard(source)
    const sheet = createDefaultSheetData()
    sheet.cards[5] = held
    localStorage.setItem("dh_character_trash_demo", JSON.stringify(sheet))
    await replaceOfficialImages(pictures("a"))
    await replaceOfficialImages(pictures("bb"))
    const updated = updateHeldCard(held, source)
    sheet.cards[5] = updated
    localStorage.setItem("dh_character_trash_demo", JSON.stringify(sheet))
    await replaceOfficialImages(new Map())
    expect(await db.officialImages.get(source.id)).toBeUndefined()
    expect((await db.officialImages.get(updated.officialImageKey!))?.size).toBe(2)
    expect((await db.officialImages.get(restoreHeldCard(updated).officialImageKey!))?.size).toBe(1)
  })

  it("reclaims detached imports only after the last copy leaves trash", async () => {
    const key = "held:test"
    const blob = new Blob(["picture"])
    await db.images.add({ key, blob, createdAt: 1, mimeType: "image/png", size: blob.size })
    const a = createArchive("a", "daggerheart")
    const b = createArchive("b", "daggerheart")
    const data = createDefaultSheetData()
    data.cards[5] = { ...createEmptyCard(), name: "图片", id: "picture", packageImageKey: key }
    saveEditedCharacterById(a.characterId, data)
    saveEditedCharacterById(b.characterId, data)
    trashCharacter(b.characterId)
    saveEditedCharacterById(a.characterId, createDefaultSheetData())
    await cleanupPackageImages([key])
    expect(await db.images.get(key)).toBeDefined()
    deleteCharacterById(b.characterId)
    await vi.waitFor(async () => expect(await db.images.get(key)).toBeUndefined())
  })

  it("B03 detects package duplicates and foreign IDs even while disabled", async () => {
    const first = await install("1")
    await s().setBatchDisabled(first.batchId, true)
    const wrong = { ...pack("2"), packageId: "different.publisher" }
    await expect(installCardPackage(wrong, new Map(), "foreign.json"))
      .rejects.toMatchObject({ validationErrors: [expect.stringContaining("demo-card")] })
    const dup = { ...wrong, domain: [...wrong.domain!, ...wrong.domain!] }
    await expect(installCardPackage(dup, new Map(), "duplicate.json"))
      .rejects.toMatchObject({ validationErrors: expect.arrayContaining([expect.stringContaining("文件内重复")]) })
    expect(s().batches.size).toBe(1)
  })

  it("B02 route recognizes official manifest and imports real downloadable JSON/ZIP example", async () => {
    const official = new JSZip()
    official.file("images-root/manifest.json", JSON.stringify({ type: "official-image-pack" }))
    const blob = await official.generateAsync({ type: "blob" })
    expect(await readCardPackage(new File([blob], "official.zip"))).toMatchObject({ kind: "official" })
    const json = await readCardPackage(new File([JSON.stringify(sample)], "example.json"))
    const zip = new JSZip()
    zip.file("cards.json", JSON.stringify(sample))
    const archive = await readCardPackage(new File([await zip.generateAsync({ type: "blob" })], "example.zip"))
    if (json.kind !== "cards" || archive.kind !== "cards") throw Error("community sample")
    const first = await installCardPackage(json.data, json.images, "example.json")
    const second = await installCardPackage(archive.data, archive.images, "example.zip", { replaceBatchId: first.batchId })
    expect(second.totalCards).toBeGreaterThan(0)
    expect(second.totalCards).toBe(first.totalCards)
  })

  it("restores one staged portable image for both a card and its original, and rolls it back when archive save fails", async () => {
    const data = createDefaultSheetData()
    const card = { ...createEmptyCard("domain"), id: "old", name: "旧牌", hasLocalImage: true, packageImageKey: "img-0" }
    data.cards[5] = { ...card, originalCard: card }
    data.cardImages = { "img-0": "data:image/png;base64,AQID" }
    await expect(importCardImageAttachments(data, async () => { throw Error("模拟档案失败") })).rejects.toThrow("模拟档案失败")
    expect(await db.images.count()).toBe(0)
    const saved = await importCardImageAttachments(data, async value => value)
    expect(saved.cardImages).toBeUndefined()
    expect(saved.cards[5].packageImageKey).toMatch(/^held:/)
    expect(saved.cards[5].packageImageKey).toBe(saved.cards[5].originalCard?.packageImageKey)
    expect(await db.images.count()).toBe(1)
    // Happy DOM can read a real Blob even though fake IDB clones it as plain
    // data in this environment. Inject the read to check the export envelope.
    const key = saved.cards[5].packageImageKey!
    const rec = (await db.images.get(key))!
    vi.spyOn(db.images, "get").mockResolvedValue({ ...rec, blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }) })
    const exported = await exportCardImageAttachments(saved)
    expect(exported.cardImages).toEqual(data.cardImages)
  })

  it("accepts the old standardized cards array inside a DHCB and does not trust embedded image keys", async () => {
    const original = { ...createEmptyCard("domain"), id: "legacy", name: "旧版卡", class: "骸骨", packageImageKey: "unknown" }
    const result = await installCardPackage({ name: "旧包", cards: [original] }, new Map(), "old.dhcb")
    expect(result.totalCards).toBe(1)
    expect(s().cards.get("legacy")?.packageImageKey).toBeUndefined()
  })
})
