import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it } from "vitest"
import { CardSource, type ExtendedStandardCard } from "@/card/card-types"
import { HOPE_PACKAGE } from "@/card/market/download"
import { CardDeckSection } from "@/components/character-sheet-page-two-sections/card-deck-section"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { holdCard } from "@/lib/held-card"

for (const deck of ["cards", "inventory_cards"] as const) {
  it.each([
    ["基础内置", CardSource.BUILTIN, undefined, false],
    ["希望与恐惧", CardSource.CUSTOM, HOPE_PACKAGE, true],
    ["外部包", CardSource.CUSTOM, "example.pack", true],
  ] as const)("%s card has the expected update action in " + deck, async (name, source, packageId, visible) => {
    const card: ExtendedStandardCard = {
      standarized: true, id: "sample", name, type: "domain", class: "", cardSelectDisplay: {}, source, packageId,
    }
    const sheet = createDefaultSheetData()
    if (deck === "cards") sheet.cards[5] = holdCard(card)
    else sheet.inventory_cards = [holdCard(card)]
    render(<CardDeckSection formData={sheet} onCardChange={() => {}} onInventoryCardChange={() => {}} />)
    if (deck === "inventory_cards") fireEvent.click(screen.getByText(/宝库卡组/))
    fireEvent.keyDown(screen.getByLabelText(name + "的副本操作"), { key: "Enter" })
    await screen.findByText("恢复选入时原版")
    expect(Boolean(screen.queryByText("更新到卡包最新版"))).toBe(visible)
  })
}
