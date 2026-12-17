import { expect, it } from "vitest"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { serializeDholDelivery } from "@/lib/dhol-client"
import { reviseHeldCard } from "@/lib/held-card"
import { CardSource, type ExtendedStandardCard } from "@/card/card-types"

const card: ExtendedStandardCard = {
  id: "sheet-custom-private-123-test", source: CardSource.ADHOC,
  standarized: true, name: "长明灯", type: "variant", class: "", level: 3,
  cardSelectDisplay: { item1: "灯", item3: "标签", item4: "RC.4" },
  variantSpecial: { realType: "" },
}

function send(input: ExtendedStandardCard) {
  const payload = JSON.parse(serializeDholDelivery({ ...createDefaultSheetData(), name: "小禾", cards: [input] }))
  return payload.sheet.cards[0]
}

it("sends the private editor's fourth field and labels an untyped private card", () => {
  expect(send(card)).toMatchObject({
    level: 3, recallCost: 4, variantSpecial: { realType: "自定义" },
    cardSelectDisplay: { item3: "标签" },
  })
})

it("uses the edited cost, including zero and clearing, instead of stale legacy keys", () => {
  const legacy = { ...card, recallCost: 9, 召回: 8, 等级: 4 }
  const edited = reviseHeldCard(legacy, { name: "长明灯", level: 2, recall: 0, realType: "法器" })
  expect(send(edited)).toMatchObject({ recallCost: 0, level: 2, variantSpecial: { realType: "法器" } })
  const cleared = send(reviseHeldCard(edited, { name: "长明灯" }))
  expect(cleared.recallCost).toBeUndefined()
  expect(cleared.召回).toBeUndefined()
  expect(cleared.等级).toBeUndefined()
  expect(legacy.recallCost).toBe(9)
})

it("keeps the third private tag even when it resembles a fee and the old ID lacks a prefix", () => {
  const old = { ...card, id: "personal-1", cardSelectDisplay: { item3: "RC.9", item4: "RC.2" } }
  const edited = reviseHeldCard(old, { name: "灯", recall: 0 })
  expect(send(edited)).toMatchObject({ recallCost: 0, cardSelectDisplay: { item3: "RC.9" } })
})

it("retains an explicit zero fee when editing a legacy domain card", () => {
  const legacy = { ...card, id: "old-1", type: "domain", cardSelectDisplay: { item3: "RC.0", item4: "LV.3" } }
  expect(send(legacy)).toMatchObject({ level: 3, recallCost: 0 })
})
