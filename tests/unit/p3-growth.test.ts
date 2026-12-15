import { beforeEach, describe, expect, it, vi } from "vitest"
import { createEmptyCard } from "@/card/card-types"
import { validateAndProcessCharacterData } from "@/lib/character-data-validator"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { convertDisplayedEvasionToManualModifier } from "@/lib/domain-card-derived-stats"
import { applyUpgrade, proficiencyCount, undoUpgrade } from "@/lib/growth"
import { swapInventoryWeapon } from "@/lib/inventory-weapon-swap"
import { choosePermanent, removePermanent } from "@/lib/permanent-effects"
import { getDisplayedAttributeValue } from "@/lib/preset-equipment"
import { useSheetStore } from "@/lib/sheet-store"

const store = useSheetStore.getState()
const sheet = () => useSheetStore.getState().sheetData
const edit = store.setSheetData
function card(id: string, type = "domain") {
  return { ...createEmptyCard(type), id, name: id, class: "骸骨" }
}
function profession(id: string, hp: number, item: string) {
  store.handleProfessionChange({ id, name: id }, {
    ...card(id, "profession"),
    professionSpecial: { 起始闪避: 10, 起始生命: hp, 起始物品: item, 希望特性: "希望" },
  })
}
function reopen(source: "json" | "html" = "json") {
  const archive = JSON.parse(JSON.stringify(sheet()))
  store.replaceSheetData(createDefaultSheetData())
  const result = validateAndProcessCharacterData(archive, source)
  expect(result.valid).toBe(true)
  store.replaceSheetData(result.data!)
}
const agility = () => getDisplayedAttributeValue(sheet(), "agility", sheet().agility?.value)

beforeEach(() => store.replaceSheetData(createDefaultSheetData()))

describe("P3 creation and resource ownership", () => {
  it("A01–02: preserves written answers, manual stars, growth and edited items on profession changes", () => {
    profession("bard", 5, "琴")
    const story = structuredClone(sheet().professionStory!)
    story.background[0].answer = "海边"
    store.updateCard(1, { ...card("college", "subclass"), cardSelectDisplay: { item1: "", item2: "", item3: "知识" } }, false)
    edit({ characterBackground: "自由文字", professionStory: story, evasionManualModifier: "3", hpMax: 8,
      presence: { checked: false, value: "2", spellcasting: true } })
    const old = sheet()
    profession("bard", 5, "琴")
    expect(sheet()).toBe(old)
    expect(old.inventory.filter(Boolean)).toHaveLength(2)
    expect(old.knowledge?.spellcasting).toBe(true)
    store.updateLevel("8")
    edit({ inventory: [old.inventory[0], "", "改过的琴", "", ""] })
    profession("wizard", 6, "书或笔")
    expect(sheet()).toMatchObject({ hpMax: 9, evasion: "13", subclass: "", characterBackground: "自由文字" })
    expect(sheet().cards[1].name).toBe("")
    expect(sheet().inventory[2]).toBe("改过的琴")
    expect(sheet().professionStory?.background[0]).toEqual(story.background[0])
    expect(sheet().knowledge?.spellcasting).toBe(false)
    expect(sheet().presence?.spellcasting).toBe(true)
  })

  it("A01: preserves capped HP across profession changes, reopen, undo and manual edits", () => {
    profession("Bard", 5, "")
    store.updateHPMax(17)
    edit(data => applyUpgrade(data, "tier1-1-0", 1, { type: "hp" }))
    profession("Guardian", 7, "")
    expect(sheet().hpMax).toBe(18)
    reopen()
    profession("Bard", 5, "")
    expect(sheet().hpMax).toBe(18)
    profession("Guardian", 7, "")
    edit(data => undoUpgrade(data, "tier1-1-0", 1))
    expect(sheet().hpMax).toBe(18)
    profession("Bard", 5, "")
    expect(sheet().hpMax).toBe(17)
    profession("Guardian", 7, "")
    store.updateHPMax(15)
    profession("Bard", 5, "")
    expect(sheet().hpMax).toBe(13)
  })

  it("A03: separates equipment from a repeated final-value edit and reset", () => {
    profession("bard", 5, "信或琴")
    store.selectArmor("天空守望者鳞甲")
    expect(sheet().evasion).toBe("12")
    for (const value of ["14", "15", "15"]) edit({ evasionManualModifier: convertDisplayedEvasionToManualModifier(sheet(), value) })
    expect(sheet().evasionManualModifier).toBe("3")
    store.selectArmor("none")
    expect(sheet().evasion).toBe("13")
    edit({ evasionManualModifier: "" })
    expect(sheet().evasion).toBe("10")
  })

  it("A04: does not infer preset identity from matching text after custom weapon storage and reopening", () => {
    edit({ armorBaseScore: "4", secondaryWeaponName: "塔盾", secondaryWeaponSelection: { mode: "preset", id: "塔盾" } })
    store.updateArmorBox(4)
    edit({ secondaryWeaponFeature: "改写" })
    expect(sheet().secondaryWeaponSelection?.mode).toBe("custom")
    expect(sheet().armorBoxes?.filter(Boolean)).toHaveLength(4)
    edit(data => swapInventoryWeapon(data, 1, "secondary"))
    reopen()
    edit(data => swapInventoryWeapon(data, 1, "secondary"))
    expect(sheet().secondaryWeaponSelection?.mode).toBe("custom")
    expect(sheet().armorValue).toBe("4")
    edit({ secondaryWeaponSelection: { mode: "preset", id: "塔盾" } })
    expect(sheet().armorValue).toBe("6")
    expect(sheet().armorBoxes?.filter(Boolean)).toHaveLength(4)
    edit({ hp: Array.from({ length: 18 }, (_, i) => i < 5) })
    store.updateHPMax(4)
    store.updateHPMax(6)
    expect(sheet().hp?.filter(Boolean)).toHaveLength(4)
  })
})

describe("P3 growth receipts", () => {
  it("A05: recalculates bounded level contributions, including historical numeric proficiency", () => {
    for (const [level, count] of [[1, 1], [2, 2], [1, 1], [2, 2], [1, 1], [8, 4], [3, 2], [8, 4]]) {
      store.updateLevel(String(level))
      expect(proficiencyCount(sheet().proficiency)).toBe(count)
    }
    store.replaceSheetData({ ...createDefaultSheetData(), level: "5", proficiency: 3 })
    store.updateLevel("1")
    expect(proficiencyCount(sheet().proficiency)).toBe(1)
    store.updateProficiency(5)
    edit({ agility: { value: "2", checked: true, spellcasting: true } })
    store.updateLevel("2")
    expect(sheet().agility?.checked).toBe(true)
    store.updateLevel("8")
    expect(sheet().agility).toMatchObject({ checked: false, value: "2", spellcasting: true })
    reopen()
    store.updateLevel("1")
    expect(proficiencyCount(sheet().proficiency)).toBe(6)
  })

  it("A06: undoes only an earlier contribution across manual edits, mark resets and portable validation", () => {
    store.updateAttribute("agility", "2")
    edit(data => applyUpgrade(data, "tier1-0-0", 0, { type: "attribute", targets: { agility: "3" } }))
    store.updateLevel("5")
    edit(data => applyUpgrade(data, "tier2-0-0", 0, { type: "attribute", targets: { agility: "4" } }))
    store.updateAttribute("agility", "5")
    edit(data => applyUpgrade(data, "tier2-7", 7, { type: "proficiency" }))
    edit(data => applyUpgrade(data, "tier2-7", 7, { type: "proficiency" }))
    reopen("html")
    edit(data => undoUpgrade(data, "tier1-0-0", 0))
    expect(agility()).toBe("4")
    expect(sheet().agility?.checked).toBe(true)
    expect(proficiencyCount(sheet().proficiency)).toBe(4)
    edit(data => undoUpgrade(data, "tier2-7", 7))
    expect(proficiencyCount(sheet().proficiency)).toBe(3)
  })

  it("A06: a zero-delta choice at the cap or a legacy checkbox cannot debit a resource", () => {
    edit({ hpMax: 18, checkedUpgrades: { tier1: {}, tier2: {}, tier3: {}, "tier1-2-0": { 2: true } } })
    edit(data => applyUpgrade(data, "tier1-1-0", 1, { type: "hp" }))
    reopen()
    edit(data => undoUpgrade(data, "tier1-1-0", 1))
    edit(data => undoUpgrade(data, "tier1-2-0", 2))
    expect(sheet()).toMatchObject({ hpMax: 18, stressMax: 6 })
  })

  it("A06: preserves intervening manual changes when undoing an earlier evasion or experience award", () => {
    profession("bard", 5, "")
    edit({ experience: ["领航", "水手"], experienceValues: ["2", "2"] })
    edit(data => applyUpgrade(data, "tier1-3-0", 3, { type: "experience", targets: { 0: "3", 1: "3" } }))
    edit(data => applyUpgrade(data, "tier1-5-0", 5, { type: "evasion", target: "11" }))
    edit({ evasionManualModifier: convertDisplayedEvasionToManualModifier(sheet(), "15") })
    store.updateExperienceValues(0, "7")
    reopen()
    edit(data => undoUpgrade(data, "tier1-3-0", 3))
    expect(sheet().experienceValues?.slice(0, 2)).toEqual(["6", "2"])
    expect(sheet().evasion).toBe("15")
    edit(data => undoUpgrade(data, "tier1-5-0", 5))
    expect(sheet().evasion).toBe("14")
  })

  it("A07: refuses an occupied slot; identifies only the edited, moved instance of a duplicate", () => {
    const original = card("duplicate")
    store.updateCard(5, original, false)
    const obtain = (slot: number) => edit(data => applyUpgrade(data, "tier1-4-0", 4, { type: "card", slot, card: original }))
    obtain(5)
    expect(sheet().checkedUpgrades?.["tier1-4-0"]).toBeUndefined()
    obtain(6)
    expect(store.moveCard(6, false, true)).toBe(true)
    store.updateCard(0, { ...sheet().inventory_cards![0], name: "改写" }, true)
    reopen()
    edit(data => undoUpgrade(data, "tier1-4-0", 4, true))
    expect(sheet().cards[5].name).toBe("duplicate")
    expect(sheet().inventory_cards?.[0].name).toBe("")
    obtain(6)
    edit(data => undoUpgrade(data, "tier1-4-0", 4, false))
    expect(sheet().cards[6].name).toBe("duplicate")
  })
})

describe("A08 existing automation", () => {
  it("counts focused bone cards only, without modifying base agility or re-awarding legacy +1", () => {
    store.updateAttribute("agility", "2")
    for (const [i, id] of ["bone-touched", "b", "c"].entries()) store.updateCard(i + 5, card(id), false)
    expect(agility()).toBe("2")
    store.updateCard(8, card("d"), false)
    expect(agility()).toBe("3")
    store.moveCard(8, false, true)
    expect(agility()).toBe("2")
    edit({ domainCardAutomation: { appliedPermanentCardIds: ["bone-touched"] } })
    store.moveCard(0, true, false)
    expect(agility()).toBe("2")
  })

  it("uses a custom armor threshold alone instead of bare bones until cleared", () => {
    store.updateLevel("1")
    store.updateCard(5, card("bare-bones"), false)
    edit({ armorThreshold: "5/10", armorSelection: { mode: "custom" } })
    expect(sheet()).toMatchObject({ minorThreshold: "6", majorThreshold: "11" })
    edit({ armorThreshold: "" })
    expect(sheet()).toMatchObject({ minorThreshold: "10", majorThreshold: "20" })
  })

  it("computes bare bones on a fresh sheet, respects custom armor and drops stale thresholds on removal", () => {
    store.updateCard(5, card("bare-bones"), false)
    expect(sheet()).toMatchObject({ minorThreshold: "10", majorThreshold: "20" })
    store.updateLevel("5")
    expect(sheet().minorThreshold).toBe("18")
    store.selectArmor(JSON.stringify({ 名称: "自制", 护甲值: 2, 伤害阈值: "5/10" }))
    expect(sheet()).toMatchObject({ armorValue: "2", minorThreshold: "10" })
    store.selectArmor("none")
    expect(sheet().minorThreshold).toBe("18")
    store.deleteCard(5, false)
    expect(sheet().minorThreshold).toBe("")
  })

  it("applies vitality and moves to the vault in one write; full vault and duplicate confirmation do nothing", () => {
    store.updateCard(5, card("vitality"), false)
    edit({ inventory_cards: Array.from({ length: 20 }, (_, i) => card(String(i))) })
    const confirm = () => edit(data => choosePermanent(data, { id: "vitality", choices: ["hp", "threshold"] }))
    const before = sheet()
    confirm()
    expect(sheet()).toBe(before)
    store.deleteCard(7, true)
    const listener = vi.fn()
    const stop = useSheetStore.subscribe(listener)
    confirm()
    confirm()
    stop()
    expect(listener).toHaveBeenCalledOnce()
    expect(sheet().inventory_cards?.[7].id).toBe("vitality")
    expect(sheet()).toMatchObject({ hpMax: 7, minorThreshold: "2" })
    reopen()
    edit(data => choosePermanent(data, { id: "vitality", choices: ["hp", "stress"] }, true))
    expect(sheet()).toMatchObject({ hpMax: 7, stressMax: 7, minorThreshold: "" })
    edit(data => removePermanent(data, "vitality"))
    expect(sheet()).toMatchObject({ hpMax: 6, stressMax: 6 })
  })

  it("tracks master of the craft by stable experience IDs through reorder, deletion, reopen and reselection", () => {
    edit({ experience: ["航海", "外交"], experienceValues: ["1", "2"] })
    store.updateCard(5, card("master-of-the-craft"), false)
    edit(data => choosePermanent(data, { id: "master-of-the-craft", targets: { mode: "one-plus-three", indices: [0] } }))
    expect(sheet().experienceValues).toEqual(["4", "2"])
    store.deleteCard(0, true)
    edit({ experience: ["外交", "航海"], experienceValues: ["2", "4"] })
    reopen()
    edit(data => choosePermanent(data, { id: "master-of-the-craft", targets: { mode: "two-plus-two", indices: [0, 1] } }, true))
    expect(sheet().experienceValues).toEqual(["4", "3"])
    edit(data => removePermanent(data, "master-of-the-craft"))
    expect(sheet().experienceValues).toEqual(["2", "1"])
  })
})

it("keeps the original receipt independent when a copied sheet undoes a contribution", () => {
  store.updateAttribute("agility", "2")
  edit(data => applyUpgrade(data, "tier1-0-0", 0, { type: "attribute", targets: { agility: "3" } }))
  const original = structuredClone(sheet())
  store.replaceSheetData(structuredClone(original))
  edit(data => undoUpgrade(data, "tier1-0-0", 0))
  expect(sheet().agility?.value).toBe("2")
  expect(original.agility?.value).toBe("3")
  expect(original.growth?.choices?.["tier1-0-0"]).toBeDefined()
})
