import "fake-indexeddb/auto"
import { afterEach, describe, expect, it } from "vitest"
import Dexie from "dexie"
import { defaultSheetData } from "@/lib/default-sheet-data"
import {
  CHARACTER_ARCHIVE_SCHEMA_VERSION, CHARACTER_DATA_PREFIX,
  deleteCharacterById, duplicateCharacter, loadCharacterById,
  saveCharacterById, saveEditedCharacterById,
} from "@/lib/multi-character-storage"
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
  localStorage.clear()
  await prepareImages(CHARACTER_DATA_PREFIX)
})

describe("character image archives", () => {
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
    saveEditedCharacterById("test", { ...defaultSheetData, characterImage: portrait })
    saveEditedCharacterById("test", { ...defaultSheetData, characterImage: companion, name: "latest" })
    expect(await countImages()).toBe(1)
    expect(loadCharacterById("test")).toMatchObject({ name: "latest", characterImage: companion })
    saveEditedCharacterById("test", defaultSheetData)
    expect(await countImages()).toBe(0)
    saveEditedCharacterById("test", { ...defaultSheetData, characterImage: portrait })
    deleteCharacterById("test")
    expect(await countImages()).toBe(0)
    expect(localStorage.getItem(key)).toBeNull()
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
