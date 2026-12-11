import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createEmptyCard, type StandardCard } from "@/card/card-types"
import { rhodesIslandCards, rhodesIslandCatalog } from "@/data/rhodes-island"
import { defaultSheetData } from "@/lib/default-sheet-data"
import { daggerheartRuleSet } from "@/lib/rulesets/daggerheart/definition"
import { rhodesIslandRuleSet } from "@/lib/rulesets/rhodes-island/definition"
import { getSheetCombatBreakdowns } from "@/lib/sheet-finalization"
import { useSheetStore } from "@/lib/sheet-store"

function createCard(id: string, type: "domain" | "ancestry" | "subclass" | "profession") {
  const card = createEmptyCard(type)
  card.id = id
  card.name = id
  card.type = type
  return card
}

describe("sheet store derived stat syncing", () => {
  beforeEach(() => {
    useSheetStore.setState({
      sheetData: {
        ...defaultSheetData,
        cards: Array(20).fill(0).map(() => createEmptyCard()),
        inventory_cards: Array(20).fill(0).map(() => createEmptyCard()),
      },
    })
  })

  afterEach(() => vi.restoreAllMocks())

  it("returns the exact current state for equivalent patches and field edits", () => {
    const store = useSheetStore.getState()
    const sheet = store.sheetData
    const listener = vi.fn()
    const unsubscribe = useSheetStore.subscribe(listener)

    try {
      store.setSheetData({})
      store.setSheetData(prev => ({ ...prev }))
      store.setSheetData({
        name: sheet.name,
        cards: structuredClone(sheet.cards),
        armorSelection: { mode: "none" },
        armorBoxes: [...sheet.armorBoxes!],
      })
      store.updateName(sheet.name)
      store.updateLevel(sheet.level)
      store.updateHP(0, false)
      store.updateHPMax(sheet.hpMax!)
      store.updateStressMax(sheet.stressMax!)
      store.updateExperience(0, sheet.experience[0])
      store.updateAttribute("agility", sheet.agility!.value)
      store.updateArmorBaseScore(sheet.armorBaseScore!)
      store.updateArmorThresholdWithDamage(sheet.armorThreshold!)

      expect(useSheetStore.getState()).toBe(store)
      expect(useSheetStore.getState().sheetData).toBe(sheet)
      expect(listener).not.toHaveBeenCalled()
    } finally {
      unsubscribe()
    }
  })

  it("shares combat math across finalization and selectors and skips it on text edits", () => {
    const normalize = vi.spyOn(daggerheartRuleSet, "normalizeSheetData")
    const derivedSources = vi.spyOn(daggerheartRuleSet, "getDerivedStatSources")
    const store = useSheetStore.getState()
    store.setSheetData({ armorBaseScore: "3", armorThreshold: "6/12", level: "3" })
    store.updateArmorBox(0)
    const priorSheet = useSheetStore.getState().sheetData
    const combat = getSheetCombatBreakdowns(priorSheet)
    expect(combat.armor.display).toBe("3")
    expect(combat.thresholds.minor.display).toBe("9")
    expect(normalize).toHaveBeenCalledOnce()
    expect(derivedSources).toHaveBeenCalledOnce()

    store.setSheetData(prev => ({ ...prev, name: "鈴蘭" }))
    store.setSheetData({ characterAppearance: "遠行者", characterBackground: "故鄉" })

    const sheet = useSheetStore.getState().sheetData
    expect(sheet.name).toBe("鈴蘭")
    expect(sheet.armorBoxes).toBe(priorSheet.armorBoxes)
    expect(getSheetCombatBreakdowns(sheet)).toBe(combat)
    expect(normalize).toHaveBeenCalledOnce()
    expect(derivedSources).toHaveBeenCalledOnce()
  })

  it("preserves armor marks for unchanged armor and resets them on armor changes or a manual clear", () => {
    const store = useSheetStore.getState()
    const sheet = () => useSheetStore.getState().sheetData
    const cards = [...sheet().cards]
    cards[0] = createCard("test-profession", "profession")
    cards[0].professionSpecial = { 起始生命: 6, 起始闪避: 10, 起始物品: "", 希望特性: "" }
    cards[5] = createCard("bare-bones", "domain")
    store.setSheetData({ cards, level: "3", armorThreshold: "6/12" })
    expect(sheet()).toMatchObject({ evasion: "10", armorValue: "3", minorThreshold: "14", majorThreshold: "27" })

    store.updateArmorBox(1)
    const markedBoxes = sheet().armorBoxes
    store.setSheetData({ primaryWeaponName: "巨剑", primaryWeaponSelection: { mode: "preset", id: "巨剑" } })
    expect(sheet().evasion).toBe("9")
    expect(sheet().armorBoxes).toBe(markedBoxes)

    store.setSheetData({ secondaryWeaponName: "塔盾", secondaryWeaponSelection: { mode: "preset", id: "塔盾" } })
    expect(sheet()).toMatchObject({ evasion: "8", armorValue: "5", armorMax: 5 })
    expect(sheet().armorBoxes).toEqual(Array(12).fill(false))

    store.updateArmorBox(0)
    store.selectArmor("全板甲")
    expect(sheet()).toMatchObject({ evasion: "6", armorValue: "6", minorThreshold: "11", majorThreshold: "20" })
    expect(sheet().armorBoxes).toEqual(Array(12).fill(false))

    store.updateArmorBox(0)
    const armoredBoxes = sheet().armorBoxes
    store.updateCard(6, createCard("fortified-armor", "domain"), false)
    store.updateLevel("4")
    expect(sheet()).toMatchObject({ minorThreshold: "14", majorThreshold: "23" })
    expect(sheet().armorBoxes).toBe(armoredBoxes)

    store.setSheetData({ evasion: "", armorValue: "", minorThreshold: "", majorThreshold: "" })
    expect(sheet()).toMatchObject({ evasion: "", armorValue: "", armorMax: 0, minorThreshold: "", majorThreshold: "" })
    expect(sheet().armorBoxes).toEqual(Array(12).fill(false))
    store.updateName("新名字")
    expect(sheet()).toMatchObject({ evasion: "", armorValue: "", minorThreshold: "", majorThreshold: "" })

    store.setSheetData({ level: "5" })
    expect(sheet()).toMatchObject({ evasion: "6", armorValue: "6", minorThreshold: "15", majorThreshold: "24" })
  })

  it("recalculates thresholds after moving bare bones out of the focused deck", () => {
    const store = useSheetStore.getState()
    const cards = [...store.sheetData.cards]
    cards[5] = createCard("bare-bones", "domain")

    store.setSheetData({
      level: "3",
      armorThreshold: "6/12",
      cards,
    })

    let state = useSheetStore.getState().sheetData
    expect(state.minorThreshold).toBe("14")
    expect(state.majorThreshold).toBe("27")

    const moved = useSheetStore.getState().moveCard(5, false, true)
    expect(moved).toBe(true)

    state = useSheetStore.getState().sheetData
    expect(state.minorThreshold).toBe("9")
    expect(state.majorThreshold).toBe("15")
  })

  it("routes Rhodes Island updates through the shared finalization pipeline", () => {
    const branch = rhodesIslandCatalog.branches.find(
      item => item.id === "ri-branch-97014a65f041",
    )!
    const professionCard = rhodesIslandCards.find(
      card => card.id === branch.professionId,
    ) as StandardCard
    const branchCard = rhodesIslandCards.find(card => card.id === branch.id) as StandardCard
    const cards = [...useSheetStore.getState().sheetData.cards]
    cards[0] = professionCard
    cards[1] = branchCard

    useSheetStore.getState().setSheetData({
      ruleSetId: "rhodes-island",
      armorThreshold: "6/12",
      professionRef: { id: professionCard.id, name: professionCard.name },
      subclassRef: { id: branchCard.id, name: branchCard.name },
      cards,
    })

    const result = useSheetStore.getState().sheetData
    expect(result.primaryWeaponName).toBe(branch.stages[0].weapon.name)
    expect(result.armorValue).toBe("1")
    expect(result.minorThreshold).toBe("8")
    expect(result.majorThreshold).toBe("13")

    const normalize = vi.spyOn(rhodesIslandRuleSet, "normalizeSheetData")
    useSheetStore.getState().setSheetData({ name: "羅德島" })
    const edited = useSheetStore.getState()
    expect(edited.sheetData.cards).toBe(result.cards)
    expect(edited.sheetData.inventory_cards).toBe(result.inventory_cards)
    expect(normalize).not.toHaveBeenCalled()

    edited.setSheetData({ primaryWeaponName: "ignored by branch automation" })
    expect(useSheetStore.getState()).toBe(edited)
  })
})
