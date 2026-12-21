import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { createEmptyCard } from "@/card/card-types"
import { printValues } from "@/character/print-reference/pages"
import { HitPointsSection } from "@/components/character-sheet-sections/hit-points-section"
import { validateAndProcessCharacterData } from "@/lib/character-data-validator"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { serializeDholDelivery } from "@/lib/dhol-client"
import {
  calculateHpMaxBreakdown, calculateStressMaxBreakdown,
  convertDisplayedHpMaxToStoredBase, convertDisplayedStressMaxToStoredBase,
} from "@/lib/domain-card-derived-stats"
import { applyUpgrade, undoUpgrade } from "@/lib/growth"
import { useSheetStore } from "@/lib/sheet-store"

const store = useSheetStore.getState()
const sheet = () => useSheetStore.getState().sheetData

function boosted() {
  const data = createDefaultSheetData()
  data.hpMax = data.stressMax = 17
  for (const [index, id] of ["School-of-War-Foundation", "Giant-Endurance", "Human-HighStamina", "Vengeance-Foundation"].entries()) {
    data.cards[index + 1] = { ...createEmptyCard(index === 0 || index === 3 ? "subclass" : "ancestry"), id, name: id }
  }
  return data
}

describe("P10.1 resource limits", () => {
  it("caps the final total and accounts for both bonuses when reversing a manual edit", () => {
    const data = boosted()
    for (const result of [calculateHpMaxBreakdown(data), calculateStressMaxBreakdown(data)]) {
      expect(result).toMatchObject({ total: 18, display: "18", automationBonus: 2 })
      expect(result.sources.map(line => line.value)).toEqual([17, 1, 1, -1])
    }
    for (const convert of [convertDisplayedHpMaxToStoredBase, convertDisplayedStressMaxToStoredBase]) {
      expect(convert(data, 18)).toBe(17)
      expect(convert(data, 17)).toBe(15)
      expect(convert(data, 0)).toBe(0)
    }
    expect(printValues({ ...data, ruleSetId: "rhodes-island" })).toMatchObject({ hpMax: 19, stressMax: 19 })
    expect(printValues({ ...data, cards: [] })).toMatchObject({ hpMax: 17, stressMax: 17 })
  })

  it.each(["json", "html"] as const)("keeps bases and growth in %s and delivery, limits print and desktop totals", source => {
    const data = { ...boosted(), hpMax: 18, growth: { hpOverflow: 2 } }
    const saved = validateAndProcessCharacterData(JSON.parse(JSON.stringify(data)), source)
    expect(saved.valid).toBe(true)
    const restored = saved.data!
    const displayed = { hpMax: 18, stressMax: 18 }
    expect(printValues(restored)).toMatchObject(displayed)
    expect(restored).toMatchObject({ hpMax: 18, stressMax: 17, growth: { hpOverflow: 2 } })
    expect(JSON.parse(serializeDholDelivery(restored)).sheet).toMatchObject({
      hpMax: 18, stressMax: 17, desktopView: displayed,
    })
    store.replaceSheetData(restored)
    store.updateHPMax(convertDisplayedHpMaxToStoredBase(sheet(), 18))
    expect(sheet().growth?.hpOverflow).toBe(2)
  })

  it("edits final values and trims used boxes at the effective minimum", () => {
    store.replaceSheetData({ ...boosted(), stress: Array(18).fill(true) })
    render(<HitPointsSection />)
    expect(screen.getByLabelText("增加生命上限")).toBeDisabled()
    fireEvent.click(screen.getByLabelText("减少生命上限"))
    expect(sheet().hpMax).toBe(15)
    expect(screen.getByLabelText("生命上限")).toHaveValue("17")
    const input = screen.getByLabelText("压力上限")
    fireEvent.change(input, { target: { value: "1" } })
    fireEvent.blur(input)
    expect(sheet().stressMax).toBe(0)
    expect(sheet().stress?.filter(Boolean)).toHaveLength(2)
  })

  it("clears a manual offset without losing permanent growth or subtracting a capped bonus twice", () => {
    store.replaceSheetData({ ...boosted(), hpMax: 18, growth: { hpOverflow: 2, vitality: { hp: 1, stress: 0 } } })
    render(<HitPointsSection />)
    fireEvent.click(screen.getByLabelText("生命上限来源说明"))
    expect(screen.getByText("最终上限修正")).toBeInTheDocument()
    fireEvent.click(screen.getByText("清除手动修正"))
    expect(sheet().hpMax).toBe(7)
    expect(sheet().growth?.hpOverflow).toBeUndefined()
    expect(screen.getByLabelText("生命上限")).toHaveValue("9")
  })

  it.each(["hp", "stress"] as const)("only undoes %s gains that were applied below the cap", type => {
    const data = boosted()
    const field = `${type}Max` as const
    const key = "tier1-1-0"
    store.replaceSheetData(data)
    store.setSheetData(prev => applyUpgrade(prev, key, 1, { type }))
    expect(sheet().growth?.choices?.[key]).toEqual({ type, delta: 0 })
    store.setSheetData({ cards: createDefaultSheetData().cards })
    store.setSheetData(prev => undoUpgrade(prev, key, 1))
    expect(sheet()[field]).toBe(17)
    store.setSheetData(prev => applyUpgrade(prev, key, 1, { type }))
    store.setSheetData({ cards: data.cards })
    store.setSheetData(prev => undoUpgrade(prev, key, 1))
    expect(sheet()[field]).toBe(17)
    expect(printValues(sheet())[field]).toBe(18)
  })
})
