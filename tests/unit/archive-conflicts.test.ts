import "fake-indexeddb/auto"
import { afterEach, expect, it } from "vitest"
import {
  ACTIVE_CHARACTER_ID_KEY, CHARACTER_LIST_KEY, trashCharacter, CHARACTER_DATA_PREFIX,
  createArchive, saveEditedCharacterById, saveCharacterById, importArchive,
  updateCharacterInMetadataList, loadCharacterById, copyConflictedArchive, reloadArchive,
} from "@/lib/multi-character-storage"
import { flushImageWrites } from "@/character/storage/images"

afterEach(async () => {
  await flushImageWrites()
  localStorage.clear()
})

function otherTabWrites(id: string) {
  const key = CHARACTER_DATA_PREFIX + id
  const raw = JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), name: "另一标签" })
  localStorage.setItem(key, raw)
  return raw
}

it("blocks stale edits, replacements and imports even when timestamps match, then allows a reload", async () => {
  const { characterId: id, characterData: data } = createArchive("原档", "daggerheart")
  updateCharacterInMetadataList(id, { saveName: "本地改名" })
  saveEditedCharacterById(id, data)
  const raw = otherTabWrites(id)
  expect(() => saveEditedCharacterById(id, data)).toThrow(/其他标签/)
  expect(() => saveCharacterById(id, data)).toThrow(/其他标签/)
  await expect(importArchive("覆盖", data, id)).rejects.toThrow(/其他标签/)
  expect(localStorage.getItem(CHARACTER_DATA_PREFIX + id)).toBe(raw)
  const latest = await reloadArchive(id, () => true)
  expect(latest.characterData.name).toBe("另一标签")
  saveEditedCharacterById(id, { ...latest.characterData, name: "重新编辑" })
  expect(loadCharacterById(id)?.name).toBe("重新编辑")
})

it("does not attach a pending portrait to another tab's edit and preserves it in a separate copy", async () => {
  const { characterId: id, characterData } = createArchive("原档", "rhodes-island")
  const data = { ...characterData, characterImage: "data:image/png;base64,YWJj" }
  saveEditedCharacterById(id, data)
  const raw = otherTabWrites(id)
  await flushImageWrites()
  expect(localStorage.getItem(CHARACTER_DATA_PREFIX + id)).toBe(raw)
  await expect(copyConflictedArchive("副本", data, () => false)).rejects.toThrow()
  const copy = await copyConflictedArchive("副本", data, () => true)
  expect(copy.characterId).not.toBe(id)
  expect(loadCharacterById(copy.characterId)?.characterImage).toBe(data.characterImage)
  expect(loadCharacterById(id)?.characterImage).not.toBe(data.characterImage)
})

it("uses this tab's selection for trash even if the shared active preference changed", () => {
  const first = createArchive("其他", "daggerheart")
  const local = createArchive("本页", "daggerheart")
  const list = JSON.parse(localStorage.getItem(CHARACTER_LIST_KEY)!)
  list.activeCharacterId = first.characterId
  localStorage.setItem(CHARACTER_LIST_KEY, JSON.stringify(list))
  localStorage.setItem(ACTIVE_CHARACTER_ID_KEY, first.characterId)
  expect(trashCharacter(local.characterId)?.characterId).toBe(first.characterId)
})

it("keeps a pending portrait across a local metadata rename", async () => {
  const { characterId: id, characterData } = createArchive("原档", "daggerheart")
  const data = { ...characterData, characterImage: "data:image/png;base64,YWJj" }
  saveEditedCharacterById(id, data)
  updateCharacterInMetadataList(id, { saveName: "本地重命名" })
  await flushImageWrites()
  expect(loadCharacterById(id)?.characterImage).toBe(data.characterImage)
})

it("does not roll back another tab's payload when a transaction detects a late conflict", async () => {
  const { commitStorage, writeVerified } = await import("@/character/storage/commit")
  const { characterId: id } = createArchive("原档", "daggerheart")
  const key = CHARACTER_DATA_PREFIX + id
  expect(() => commitStorage([key], () => {
    otherTabWrites(id)
    writeVerified(key, { name: "旧姓名" })
  })).toThrow(/其他标签/)
  expect(JSON.parse(localStorage.getItem(key)!).name).toBe("另一标签")
})
