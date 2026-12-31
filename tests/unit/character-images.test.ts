import "fake-indexeddb/auto"
import { afterEach, describe, expect, it, vi } from "vitest"
import Dexie from "dexie"
import { defaultSheetData } from "@/lib/default-sheet-data"
import {
  CHARACTER_ARCHIVE_SCHEMA_VERSION, CHARACTER_DATA_PREFIX,
  applyCloudSnapshot, setActiveCharacterId, deleteCharacterById, duplicateCharacter, loadCharacterById, createArchive, importArchive,
  trashCharacter, restoreCharacter, loadCharacterList, getActiveCharacterId, saveCharacterList,
  saveCharacterById, saveEditedCharacterById,
} from "@/lib/multi-character-storage"
import { captureLocalSnapshot } from "@/character/cloud/local"
import { unionSnapshots } from "@/character/cloud/model"
import { flushImageWrites, prepareImages } from "@/character/storage/images"

const portrait = "data:image/png;base64,YWJj"
const companion = "data:image/webp;base64,YWJk"
const key = CHARACTER_DATA_PREFIX + "test"
async function countImages() {
  await flushImageWrites()
  const db = new Dexie("dh-character-images")
  await db.open()
  try { return await db.table("images").count() }
  finally { db.close() }
}

afterEach(async () => {
  vi.restoreAllMocks()
  localStorage.clear()
  await prepareImages(CHARACTER_DATA_PREFIX)
})

describe("character image archives", () => {
  it("keeps the old sheet and both images when staging an overwrite fails", async () => {
    const first = createArchive("original", "daggerheart")
    const original = { ...first.characterData, characterImage: portrait, companionImage: companion }
    await importArchive("original", original, first.characterId)
    expect(await countImages()).toBe(2)
    const fail = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => {
      throw new DOMException("full", "QuotaExceededError")
    })
    await expect(importArchive("overwrite", { ...original, name: "wrong", characterImage: companion },
      first.characterId)).rejects.toThrow()
    expect(fail).toHaveBeenCalled()
    expect(getActiveCharacterId()).toBe(first.characterId)
    expect(loadCharacterList().characters).toHaveLength(1)
    expect(loadCharacterById(first.characterId)).toMatchObject(original)
    expect(await countImages()).toBe(2)
  })

  it("retains image ownership through trash, restore and permanent deletion", async () => {
    const first = createArchive("first", "daggerheart")
    const data = { ...first.characterData, characterImage: portrait, companionImage: companion }
    await importArchive("first", data, first.characterId)
    const copy = await importArchive("copy", data)
    trashCharacter(first.characterId)
    await prepareImages(CHARACTER_DATA_PREFIX)
    expect(await countImages()).toBe(4)
    restoreCharacter(first.characterId)
    expect(loadCharacterById(first.characterId)).toMatchObject(data)
    trashCharacter(copy.characterId)
    deleteCharacterById(copy.characterId)
    expect(await countImages()).toBe(2)
    expect(loadCharacterById(first.characterId)).toMatchObject(data)
  })

  it("migrates even current-schema archives and hydrates both images for export", async () => {
    localStorage.setItem(key, JSON.stringify({ ...defaultSheetData, characterImage: portrait,
      companionImage: companion, schemaVersion: CHARACTER_ARCHIVE_SCHEMA_VERSION }))
    await prepareImages(CHARACTER_DATA_PREFIX)
    expect(localStorage.getItem(key)).not.toContain("data:image")
    expect(await countImages()).toBe(2)
    await prepareImages(CHARACTER_DATA_PREFIX)
    expect(loadCharacterById("test")).toMatchObject({ characterImage: portrait, companionImage: companion })
    expect(loadCharacterById("test")).not.toHaveProperty("imageAssets")
  })

  it("keeps imported portraits independent across copies, edits and deletion", async () => {
    saveCharacterById("test", { ...defaultSheetData, characterImage: portrait })
    expect(localStorage.getItem(key)).not.toContain("data:image")
    expect(loadCharacterById("test")?.characterImage).toBe(portrait)
    saveCharacterById("copy", duplicateCharacter("test", "copy")!)
    expect(await countImages()).toBe(2)
    deleteCharacterById("test")
    expect(await countImages()).toBe(1)
    expect(loadCharacterById("copy")?.characterImage).toBe(portrait)
  })

  it("does not resurrect deleted or replaced images after an autosave race", async () => {
    const timestamp = new Date().toISOString()
    saveCharacterList({ activeCharacterId: "test", lastUpdated: timestamp, characters: [
      { id: "test", ruleSetId: "daggerheart", saveName: "T", createdAt: timestamp, lastModified: timestamp, order: 0 },
    ] })
    saveEditedCharacterById("test", { ...defaultSheetData, characterImage: portrait })
    saveEditedCharacterById("test", { ...defaultSheetData, characterImage: companion, name: "latest" })
    expect(await countImages()).toBe(1)
    expect(loadCharacterById("test")).toMatchObject({ name: "latest", characterImage: companion })
    saveEditedCharacterById("test", defaultSheetData)
    expect(await countImages()).toBe(0)
    saveEditedCharacterById("test", { ...defaultSheetData, characterImage: portrait })
    createArchive("other", "daggerheart")
    trashCharacter("test")
    deleteCharacterById("test")
    expect(() => saveEditedCharacterById("test", defaultSheetData)).toThrow()
    expect(await countImages()).toBe(0)
    expect(localStorage.getItem(key)).toBeNull()
  })

  it("preserves an uncached foreign portrait during a text edit and copies it to both union versions", async () => {
    const { characterId } = createArchive("other tab", "daggerheart")
    const archive = CHARACTER_DATA_PREFIX + characterId
    await prepareImages(CHARACTER_DATA_PREFIX)
    const db = new Dexie("dh-character-images")
    await db.open()
    try {
      await db.table("images").put({ archive, key: "foreign", field: "characterImage", url: portrait })
    } finally { db.close() }
    const raw = JSON.parse(localStorage.getItem(archive)!)
    localStorage.setItem(archive, JSON.stringify({ ...raw, imageAssets: { characterImage: "foreign" } }))
    const data = loadCharacterById(characterId)!
    // Simulate opening the new version before a storage event warmed this tab.
    setActiveCharacterId(characterId)
    saveEditedCharacterById(characterId, { ...data, name: "edited" })
    expect(JSON.parse(localStorage.getItem(archive)!).imageAssets.characterImage).toBe("foreign")
    const local = await captureLocalSnapshot()
    const cloud = structuredClone(local)
    cloud.characters[0].sheet.name = "remote"
    await applyCloudSnapshot(unionSnapshots(local, cloud), () => true)
    await flushImageWrites()
    expect(loadCharacterList().characters.map(item => loadCharacterById(item.id)?.characterImage)).toEqual([portrait, portrait])
  })

  it("still loads the full character archive when an IndexedDB image asset is missing", async () => {
    saveCharacterById("test", {
      ...defaultSheetData,
      name: "Preserved Hero",
      characterBackground: "Existing story",
      characterImage: portrait,
    })
    await flushImageWrites()

    const db = new Dexie("dh-character-images")
    await db.open()
    try { await db.table("images").clear() }
    finally { db.close() }

    await prepareImages(CHARACTER_DATA_PREFIX)
    const loaded = loadCharacterById("test")
    expect(loaded).not.toBeNull()
    expect(loaded?.name).toBe("Preserved Hero")
    expect(loaded?.characterBackground).toBe("Existing story")
    expect(loaded?.characterImage).toBe("")
  })
})
