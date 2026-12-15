import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import BeastForms from "@/components/character-sheet-page-beast-forms"
import MartialStances from "@/components/character-sheet-page-martial-stances"
import { HitPointsSection } from "@/components/character-sheet-sections/hit-points-section"
import { useSheetStore } from "@/lib/sheet-store"
import { cleanAndNormalizeData } from "@/lib/character-data-validator"
import { migrateSheetData } from "@/lib/sheet-data-migration"

import legacySheet from "../fixtures/legacy-sheet.json"

const initial = useSheetStore.getState()
afterEach(() => {
  cleanup()
  useSheetStore.setState(initial)
})

describe("Daggerheart optional pages", () => {
  it("paginates all 24 compiled forms without changing the character", () => {
    const { container } = render(<BeastForms />)
    const ids = new Set<string>()
    for (const tier of [1, 2, 3, 4]) {
      fireEvent.click(screen.getByRole("button", { name: "位阶 " + tier }))
      const entries = container.querySelectorAll<HTMLElement>("[data-form-id]")
      expect(entries).toHaveLength(6)
      entries.forEach(entry => ids.add(entry.dataset.formId!))
    }
    expect(ids.size).toBe(24)
    expect(useSheetStore.getState().sheetData).toBe(initial.sheetData)
  })

  it("preserves optional flags and stance state when importing an older visibility record", () => {
    const martialStances = { known: ["favored"], active: "favored", focus: 3 }
    const pageVisibility = { beastForms: true, martialStances: true, rangerCompanion: true }
    const legacy = { ...initial.sheetData, martialStances, pageVisibility, characterBackground: "原有背景" }
    expect(migrateSheetData(cleanAndNormalizeData(legacy))).toMatchObject({
      pageVisibility, martialStances, characterBackground: "原有背景",
    })
    expect(migrateSheetData({}).pageVisibility?.beastForms).toBeFalsy()
  })

  it("preserves retired fields across JSON import and repeated migration", () => {
    const first = migrateSheetData(cleanAndNormalizeData(legacySheet))
    const second = migrateSheetData(cleanAndNormalizeData(JSON.parse(JSON.stringify(first))))
    expect(second).toMatchObject(legacySheet)
  })

  it.each(["生命", "压力"])("only truncates %s marks on a committed reduction", name => {
    render(<HitPointsSection />)
    fireEvent.click(screen.getByLabelText(name + "第 5 格"))
    const input = screen.getByLabelText(name + "上限")
    fireEvent.change(input, { target: { value: "1" } })
    expect(screen.getByText("已标记 5 / 6")).toBeInTheDocument()
    fireEvent.change(input, { target: { value: "12" } })
    fireEvent.blur(input)
    expect(screen.getByText("已标记 5 / 12")).toBeInTheDocument()
    fireEvent.change(input, { target: { value: "4" } })
    fireEvent.blur(input)
    expect(screen.getByText("已标记 4 / 4")).toBeInTheDocument()
  })

  it("renders a read-only reference and keeps old records when HP changes", () => {
    const cards = [...initial.sheetData.cards]
    cards[5] = { ...cards[5], id: "Giant-Endurance", name: "坚韧" }
    initial.setSheetData({ level: "1", hpMax: 6, cards })
    const editor = render(<MartialStances />)
    expect(editor.container.querySelectorAll("[data-stance-id]")).toHaveLength(16)
    expect(editor.container.querySelector(".martial-stance-tier :is(button,[role=checkbox])")).toBeNull()
    initial.setSheetData({ martialStances: { known: ["favored"], active: "favored", focus: 3 } })
    editor.unmount()
    render(<HitPointsSection />)
    fireEvent.click(screen.getByLabelText("生命第 6 格"))
    expect(screen.getByText("已标记 6 / 7")).toBeInTheDocument()
    expect(useSheetStore.getState().sheetData.martialStances).toMatchObject({ active: "favored", focus: 3 })
    fireEvent.click(screen.getByLabelText("生命第 7 格"))
    expect(useSheetStore.getState().sheetData.martialStances?.active).toBe("favored")
    fireEvent.click(screen.getByLabelText("减少生命上限"))
    expect(screen.getByText("已标记 6 / 6")).toBeInTheDocument()
    expect(useSheetStore.getState().sheetData.hpMax).toBe(5)
    fireEvent.change(screen.getByLabelText("压力上限"), { target: { value: "18" } })
    fireEvent.blur(screen.getByLabelText("压力上限"))
    expect(screen.getByLabelText("增加压力上限")).toBeDisabled()
    expect(screen.getByLabelText("压力第 18 格")).toBeEnabled()
  })
})
