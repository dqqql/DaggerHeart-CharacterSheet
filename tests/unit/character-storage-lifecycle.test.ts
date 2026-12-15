import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  CHARACTER_DATA_PREFIX, CHARACTER_LIST_KEY, MAX_CHARACTERS, TRASH_TTL, createArchive,
  createNewCharacter, importArchive, loadCharacterById, loadCharacterList,
  migrateToMultiCharacterStorage, purgeExpiredCharacters, restoreCharacter, switchToRuleSet,
  trashCharacter, getActiveCharacterId, deleteCharacterById, saveEditedCharacterById,
} from "@/lib/multi-character-storage"
import { validateJSONCharacterData } from "@/lib/character-data-validator"
import { useSheetStore } from "@/lib/sheet-store"
import legacy from "../fixtures/legacy-sheet.json"

const key = (id: string) => CHARACTER_DATA_PREFIX + id
const room = (id: string) => "dhol_last_room_code:" + id

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
})

describe("archive lifecycle", () => {
  it("enforces independent quotas across creation, import and restore without losing the pending save", async () => {
    for (const rule of ["daggerheart", "rhodes-island"] as const) {
      const first = switchToRuleSet(rule)
      for (let i = 1; i < MAX_CHARACTERS; i++) createArchive(String(i), rule)
      expect(() => createArchive("overflow", rule)).toThrow(/30/)
      await expect(importArchive("copy", first.characterData)).rejects.toThrow(/30/)
      trashCharacter(first.characterId)
      const extra = await importArchive("new", first.characterData)
      expect(() => restoreCharacter(first.characterId)).toThrow(/30/)
      expect(loadCharacterList().trash.map(c => c.id)).toContain(first.characterId)
      trashCharacter(extra.characterId)
      restoreCharacter(first.characterId)
      expect(loadCharacterById(first.characterId)?.name).toBe(first.characterData.name)
    }
    expect(loadCharacterList().characters).toHaveLength(60)
    expect(switchToRuleSet("daggerheart").characterId).toBe(getActiveCharacterId("daggerheart"))
  })

  it("preserves trash across a broken index, expires exactly at seven days and ignores unrelated keys", () => {
    vi.useFakeTimers()
    const a = createArchive("A", "daggerheart")
    const b = createArchive("B", "daggerheart")
    localStorage.setItem(room(b.characterId), "ABC123")
    trashCharacter(b.characterId)
    localStorage.setItem(CHARACTER_LIST_KEY, "{")
    localStorage.setItem(key("unrelated"), '{"hello":true}')
    expect(loadCharacterList().characters.map(c => c.id)).toEqual([a.characterId])
    expect(loadCharacterList().trash[0].saveName).toBe("B")
    expect(() => saveEditedCharacterById(b.characterId, b.characterData)).toThrow()
    vi.advanceTimersByTime(TRASH_TTL - 1)
    expect(purgeExpiredCharacters()).toBe(0)
    vi.advanceTimersByTime(1)
    expect(() => restoreCharacter(b.characterId)).toThrow()
    expect(purgeExpiredCharacters()).toBe(1)
    expect(localStorage.getItem(key(b.characterId))).toBeNull()
    expect(localStorage.getItem(room(b.characterId))).toBeNull()
    expect(localStorage.getItem(key("unrelated"))).not.toBeNull()
    expect(() => deleteCharacterById(a.characterId)).toThrow()
  })

  it("separates duplicate names, overwrites only the current rule and clears local room bindings", async () => {
    const a = createArchive("同名", "daggerheart")
    localStorage.setItem(room(a.characterId), "ABC123")
    const b = await importArchive("同名", a.characterData)
    expect(b.characterId).not.toBe(a.characterId)
    expect(localStorage.getItem(room(b.characterId))).toBeNull()
    localStorage.setItem(room(b.characterId), "XYZ234")
    await expect(importArchive("x", createNewCharacter("x", "rhodes-island"), b.characterId)).rejects.toThrow()
    await expect(importArchive("x", a.characterData, a.characterId)).rejects.toThrow()
    expect(localStorage.getItem(room(b.characterId))).toBe("XYZ234")
    await importArchive("ignored", createNewCharacter("新姓名"), b.characterId)
    expect(loadCharacterList().characters.map(c => c.saveName)).toEqual(["同名", "同名"])
    expect(loadCharacterById(b.characterId)?.name).toBe("新姓名")
    expect(localStorage.getItem(room(b.characterId))).toBeNull()
    expect(localStorage.getItem(room(a.characterId))).toBe("ABC123")
  })

  it.each([true, false])("rolls back an index quota failure, overwrite=%s", async overwrite => {
    const a = createArchive("原档", "daggerheart")
    localStorage.setItem(room(a.characterId), "ABC123")
    const before = JSON.stringify(localStorage)
    const stored = localStorage.setItem.bind(localStorage)
    vi.spyOn(localStorage, "setItem").mockImplementation((k, value) => {
      if (k === CHARACTER_LIST_KEY) throw new DOMException("full", "QuotaExceededError")
      stored(k, value)
    })
    await expect(importArchive("新档", createNewCharacter("新姓名"), overwrite ? a.characterId : undefined)).rejects.toThrow()
    expect(JSON.parse(JSON.stringify(localStorage))).toEqual(JSON.parse(before))
    expect(getActiveCharacterId()).toBe(a.characterId)
    expect(loadCharacterById(a.characterId)?.name).toBe(a.characterData.name)
    expect(localStorage.getItem(room(a.characterId))).toBe("ABC123")
  })

  it("keeps old single-save input on failure and migrates it once on retry", async () => {
    const source = JSON.stringify({ ...legacy, hope: [false, true], includePageThreeInExport: true })
    localStorage.setItem("persistentFormData", source)
    localStorage.setItem("focused_card_ids", '["saved-id"]')
    vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => { throw new Error("quota") })
    expect(() => migrateToMultiCharacterStorage()).toThrow()
    expect(localStorage.getItem(CHARACTER_LIST_KEY)).toBeNull()
    expect(localStorage.getItem("persistentFormData")).toBe(source)
    await migrateToMultiCharacterStorage()
    await migrateToMultiCharacterStorage()
    expect(loadCharacterList().characters).toHaveLength(1)
    expect(loadCharacterById(getActiveCharacterId()!)).toMatchObject({
      ...legacy, hope: 2, pageVisibility: { rangerCompanion: true }, focused_card_ids: ["saved-id"],
    })
  })

  it("round-trips extension data and legacy selections but strips private bindings", async () => {
    createArchive("原档", "daggerheart")
    const fields = { ...legacy, professionRef: { id: "legacy", name: "旧职业" }, checkedUpgrades: { custom: true },
      domainCardAutomation: { previous: 2 }, customFutureData: { zero: 0 }, mixedAncestryEnabled: true }
    const result = validateJSONCharacterData(JSON.stringify({
      ...createNewCharacter("A"), ...fields, roomCode: "ABC123", imageAssets: { characterImage: "other" },
    }))
    const b = await importArchive("测试", result.data!)
    const loaded = loadCharacterById(b.characterId)!
    expect(loaded).toMatchObject(fields)
    expect(loaded).not.toHaveProperty("roomCode")
    expect(loaded).not.toHaveProperty("archiveMeta")
    expect(validateJSONCharacterData(JSON.stringify(loaded)).data).toMatchObject(fields)
  })

  it("preserves Rhodes Island selections and companion training across repeated JSON round trips", async () => {
    const original = switchToRuleSet("rhodes-island").characterData
    const fields = {
      selectedModule: "y", branchUpgradeCount: 2,
      rhodesIslandRelationshipAnswers: { operator: { backgroundQuestions: ["故乡"], relationships: ["同伴"] } },
      trainingOptions: { ...original.trainingOptions, bonded: [true, false] },
      armorTemplate: original.armorTemplate,
    }
    let json = JSON.stringify({ ...original, ...fields })
    for (let pass = 0; pass < 2; pass++) {
      const { data } = validateJSONCharacterData(json)
      const archive = await importArchive("干员", data!)
      useSheetStore.getState().replaceSheetData(archive.characterData)
      saveEditedCharacterById(archive.characterId, useSheetStore.getState().sheetData)
      switchToRuleSet("daggerheart")
      const reopened = switchToRuleSet("rhodes-island")
      expect(reopened.characterId).toBe(archive.characterId)
      json = JSON.stringify(reopened.characterData)
      expect(JSON.parse(json)).toMatchObject(fields)
    }
  })

  it("does not use the previous sheet's subclass to clear manually marked spellcasting", () => {
    const old = createNewCharacter("old")
    old.cards[1].cardSelectDisplay = { item1: "", item2: "", item3: "敏捷" }
    const next = createNewCharacter("next")
    next.agility!.spellcasting = true
    useSheetStore.getState().replaceSheetData(old)
    useSheetStore.getState().replaceSheetData(next)
    expect(useSheetStore.getState().sheetData.agility?.spellcasting).toBe(true)
  })
})
