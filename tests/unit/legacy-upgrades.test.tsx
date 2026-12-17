import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it } from "vitest"
import { referenceCheckValue } from "@/character/print-reference/model"
import CharacterSheetPageTwo from "@/components/character-sheet-page-two"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { applyUpgrade } from "@/lib/growth"
import { useSheetStore } from "@/lib/sheet-store"

const mobileStyles = readFileSync("components/layout/mobile-sheet.css", "utf8")
const sheet = () => useSheetStore.getState().sheetData
afterEach(() => {
  cleanup()
  useSheetStore.setState({ sheetData: createDefaultSheetData() })
})

function openUpgrades() {
  useSheetStore.setState({ sheetData: {
    ...createDefaultSheetData("daggerheart"), hpMax: 8,
    checkedUpgrades: {
      tier1: { 1: true, 5: true }, tier2: { 7: true }, tier3: {},
      "tier1-5-0": { 5: false }, "tier1-0": { 0: true },
    },
  } })
  render(<CharacterSheetPageTwo />)
  fireEvent.click(screen.getByRole("button", { name: /升级选项/ }))
}

it("renders legacy flags like print and clears both paired marks without debiting proficiency", () => {
  openUpgrades()
  const pair = screen.getAllByTestId("checkbox-tier2-7")
  expect(pair).toHaveLength(2)
  const proficiency = sheet().proficiency
  const verify = (checked: boolean) => pair.forEach((button, i) => {
    expect(referenceCheckValue("guide.3.prof." + (i + 1), sheet())).toBe(checked)
    expect(button).toHaveAttribute("aria-pressed", String(checked))
  })
  verify(true)
  fireEvent.click(pair[1])
  verify(false)
  expect(sheet().proficiency).toEqual(proficiency)
  expect(screen.getByTestId("checkbox-tier1-5-0")).toHaveAttribute("aria-pressed", "false")
  expect(screen.getByTestId("checkbox-tier1-0-0")).toHaveAttribute("aria-pressed", "true")
  expect(screen.getByTestId("checkbox-tier1-0-1")).toHaveAttribute("aria-pressed", "false")
})

it("clears the first legacy HP slot without modifying HP or a later independent choice", () => {
  openUpgrades()
  const first = screen.getByTestId("checkbox-tier1-1-0")
  const second = screen.getByTestId("checkbox-tier1-1-1")
  expect(second).toHaveAttribute("aria-pressed", "false")
  fireEvent.click(second)
  expect(sheet().hpMax).toBe(9)
  fireEvent.click(first)
  expect(sheet().hpMax).toBe(9)
  expect(referenceCheckValue("guide.2.hp.1", sheet())).toBe(false)
  expect(referenceCheckValue("guide.2.hp.2", sheet())).toBe(true)
  fireEvent.click(second)
  expect(sheet().hpMax).toBe(8)
})

it("guards against directly reapplying a legacy choice", () => {
  openUpgrades()
  expect(applyUpgrade(sheet(), "tier1-1-0", 1, { type: "hp" })).toEqual({})
})

it("gives mobile upgrade buttons independent touch targets for direct and popover choices", () => {
  openUpgrades()
  const panel = screen.getByTestId("checkbox-tier1-1-0").closest("[data-dh-upgrades-panel]")!
  panel.parentElement!.setAttribute("data-dh-reader", "")
  const style = document.createElement("style")
  document.head.append(style)
  try {
    style.textContent = mobileStyles
    const media = Array.from(style.sheet!.cssRules).find(rule => rule instanceof CSSMediaRule && rule.conditionText.includes("1023px")) as CSSMediaRule
    style.textContent = Array.from(media.cssRules, rule => rule.cssText).join("\n")
    for (const key of ["tier1-1-0", "tier1-0-1", "tier2-7"]) {
      const button = screen.getAllByTestId("checkbox-" + key)[0]
      const css = getComputedStyle(button)
      expect(parseFloat(css.width)).toBeGreaterThanOrEqual(36)
      expect(parseFloat(css.height)).toBeGreaterThanOrEqual(40)
    }
  } finally {
    style.remove()
  }
})
