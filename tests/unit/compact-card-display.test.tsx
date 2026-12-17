import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { CardDeckSection } from "@/components/character-sheet-page-two-sections/card-deck-section"

it("shows level and zero cost without losing the private card's tags", () => {
  const sheet = createDefaultSheetData()
  sheet.cards[5] = {
    standarized: true, id: "sheet-custom-private-12-test", name: "星图", type: "variant", class: "",
    level: 3, cardSelectDisplay: { item1: "塔", item2: "月", item3: "星", item4: "RC.0" },
  }
  const html = renderToStaticMarkup(<CardDeckSection formData={sheet} onCardChange={() => {}} onInventoryCardChange={() => {}} />)
  for (const text of ["星图", "自定义", "Lv.3", "RC.0", "塔", "月", "星"]) expect(html).toContain(text)
})
