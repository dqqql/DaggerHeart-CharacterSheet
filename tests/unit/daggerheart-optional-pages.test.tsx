import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import BeastForms from "@/components/character-sheet-page-beast-forms"
import MartialStances from "@/components/character-sheet-page-martial-stances"
import { HitPointsSection } from "@/components/character-sheet-sections/hit-points-section"
import { useSheetStore } from "@/lib/sheet-store"
import { cleanAndNormalizeData } from "@/lib/character-data-validator"
import { migrateSheetData } from "@/lib/sheet-data-migration"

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

  it("spends Focus once, then exits at the displayed HP limit even with the stance page closed", () => {
    const cards = [...initial.sheetData.cards]
    cards[5] = { ...cards[5], id: "Giant-Endurance", name: "坚韧" }
    initial.setSheetData({ level: "1", hpMax: 6, cards })
    const editor = render(<MartialStances />)
    fireEvent.click(screen.getByLabelText("掌握应手"))
    fireEvent.click(screen.getByLabelText("专注第3点"))
    fireEvent.click(screen.getByLabelText("激活应手，花费1专注点"))
    editor.unmount()
    render(<HitPointsSection />)
    fireEvent.click(screen.getByLabelText("生命第 6 格"))
    expect(screen.getByText("已标记 6 / 7")).toBeInTheDocument()
    expect(useSheetStore.getState().sheetData.martialStances).toMatchObject({ active: "favored", focus: 2 })
    fireEvent.click(screen.getByLabelText("生命第 7 格"))
    expect(useSheetStore.getState().sheetData.martialStances?.active).toBeNull()
    fireEvent.click(screen.getByLabelText("减少生命上限"))
    expect(screen.getByText("已标记 6 / 6")).toBeInTheDocument()
    expect(useSheetStore.getState().sheetData.hpMax).toBe(5)
    fireEvent.change(screen.getByLabelText("压力上限"), { target: { value: "18" } })
    expect(screen.getByLabelText("增加压力上限")).toBeDisabled()
    expect(screen.getByLabelText("压力第 18 格")).toBeEnabled()
  })
})
