import { describe, expect, it } from "vitest"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { hiddenDualSpellcastBadges } from "@/components/print/reference-sheet"

describe("hiddenDualSpellcastBadges", () => {
  it("hides only the unselected subclass spellcast badge on witch", () => {
    const moonSheet = createDefaultSheetData()
    moonSheet.instinct!.spellcasting = true
    moonSheet.knowledge!.spellcasting = false
    expect(hiddenDualSpellcastBadges("witch", moonSheet).map((b) => b.trait)).toEqual([
      "knowledge",
    ])

    const hedgeSheet = createDefaultSheetData()
    hedgeSheet.instinct!.spellcasting = false
    hedgeSheet.knowledge!.spellcasting = true
    expect(hiddenDualSpellcastBadges("witch", hedgeSheet).map((b) => b.trait)).toEqual([
      "instinct",
    ])
  })

  it("hides both badges when no spellcast trait is active on witch or assassin", () => {
    const blank = createDefaultSheetData()
    expect(hiddenDualSpellcastBadges("witch", blank).map((b) => b.trait)).toEqual([
      "instinct",
      "knowledge",
    ])
    expect(hiddenDualSpellcastBadges("assassin", blank).map((b) => b.trait)).toEqual([
      "agility",
      "knowledge",
    ])
  })

  it("hides only the unselected subclass spellcast badge on assassin", () => {
    const execSheet = createDefaultSheetData()
    execSheet.agility!.spellcasting = true
    expect(hiddenDualSpellcastBadges("assassin", execSheet).map((b) => b.trait)).toEqual([
      "knowledge",
    ])

    const poisonSheet = createDefaultSheetData()
    poisonSheet.knowledge!.spellcasting = true
    expect(hiddenDualSpellcastBadges("assassin", poisonSheet).map((b) => b.trait)).toEqual([
      "agility",
    ])
  })

  it("does not mask single-spellcast professions", () => {
    const sheet = createDefaultSheetData()
    expect(hiddenDualSpellcastBadges("wizard", sheet)).toEqual([])
    expect(hiddenDualSpellcastBadges("warlock", sheet)).toEqual([])
  })
})
