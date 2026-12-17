import { it, expect } from "vitest"
import { validateAndProcessCharacterData } from "@/lib/character-data-validator"
import { serializeDholDelivery } from "@/lib/dhol-client"
import { migrateSheetData } from "@/lib/sheet-data-migration"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { createArchive, saveEditedCharacterById, loadCharacterById } from "@/lib/multi-character-storage"
import { createEmptyCard } from "@/card/card-types"
import { holdCard, reviseHeldCard } from "@/lib/held-card"
import { applyUpgrade } from "@/lib/growth"
import { useSheetStore } from "@/lib/sheet-store"
it("reopens the upgraded synthetic sheet with equipped shield and held card", () => {
  const first = createArchive("验收一", "daggerheart")
  const store = useSheetStore.getState(),
    sheet = () => useSheetStore.getState().sheetData
  store.replaceSheetData(first.characterData)
  store.handleProfessionChange(
    { id: "Bard", name: "吟游诗人" },
    {
      ...createEmptyCard("profession"),
      id: "Bard",
      name: "吟游诗人",
      class: "吟游诗人",
      professionSpecial: { 起始生命: 5, 起始闪避: 10, 希望特性: "鼓舞", 起始物品: "乐器" },
    },
  )
  store.updateCard(
    1,
    { ...createEmptyCard("subclass"), id: "sub", name: "旅人", cardSelectDisplay: { item3: "知识" } },
    false,
  )
  store.setSheetData({
    name: "星垂",
    armorBaseScore: "4",
    secondaryWeaponName: "塔盾",
    secondaryWeaponSelection: { mode: "preset", id: "塔盾" },
    adventureNotes: { backstory: "PRIVATE-P8" },
  })
  const card = holdCard({
    ...createEmptyCard("domain"),
    id: "custom",
    name: "自制卡",
    description: "原文",
    class: "骸骨",
    level: 1,
  })
  store.updateCard(5, card, false)
  store.updateCard(
    5,
    reviseHeldCard(sheet().cards[5], { name: "星语", description: "改写星语", level: 1, recall: 2 }),
    false,
  )
  store.setSheetData({ level: "2" })
  store.setSheetData((data) => applyUpgrade(data, "tier1-1-0", 1, { type: "hp" }))
  saveEditedCharacterById(first.characterId, sheet())
  createArchive("验收二", "daggerheart")
  const saved = loadCharacterById(first.characterId)!
  expect(saved.cards[5].description).toBe("改写星语")
  expect(saved.checkedUpgrades?.["tier1-1-0"][1]).toBe(true)
  expect(saved.armorValue).toBe("6")
  expect(saved.knowledge?.spellcasting).toBe(true)
  for (const format of ["json", "html"] as const) {
    const imported = validateAndProcessCharacterData(JSON.parse(JSON.stringify(saved)), format).data!
    expect(imported.subclassRef).toEqual({ id: "sub", name: "旅人" })
    const reopened = migrateSheetData(imported)
    expect(reopened.subclassRef).toEqual(imported.subclassRef)
    const delivery = JSON.parse(serializeDholDelivery(reopened)).sheet
    expect(delivery.cards.map((c: { name: string }) => c.name)).toEqual(["吟游诗人", "旅人", "星语"])
    expect(delivery.spellcastTrait).toBe("knowledge")
    expect(delivery.desktopView).toMatchObject({ armorValue: "6", hpMax: 6 })
    expect(delivery.adventureNotes).toBeUndefined()
  }
})

it("only recovers typed SRD slots and respects selected IDs and the mixed ancestry switch", () => {
  const data = createDefaultSheetData()
  data.cards[0] = { ...createEmptyCard("profession"), id: "old", name: "旧职业" }
  data.cards[1] = { ...createEmptyCard("domain"), id: "domain", name: "领域卡" }
  data.cards[2] = { ...createEmptyCard("ancestry"), id: "a", name: "人类" }
  data.cards[3] = { ...createEmptyCard("ancestry"), id: "b", name: "精灵" }
  data.cards[4] = { ...createEmptyCard("community"), id: "c", name: "社群" }
  data.professionRef = { id: "new", name: "新职业" }
  data.mixedAncestryEnabled = false
  const migrated = migrateSheetData(data)
  expect(migrated.professionRef).toEqual(data.professionRef)
  expect(migrated.subclassRef?.id).toBe("")
  expect(migrated.ancestry1Ref?.id).toBe("a")
  expect(migrated.ancestry2Ref?.id).toBe("")
  expect(migrated.communityRef?.id).toBe("c")
  expect(migrateSheetData({ ...data, mixedAncestryEnabled: true }).ancestry2Ref?.id).toBe("b")
  expect(migrateSheetData({ ...data, ruleSetId: "rhodes-island" }).communityRef?.id).toBe("")
})
