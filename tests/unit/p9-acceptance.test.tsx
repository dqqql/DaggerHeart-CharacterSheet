import { render } from "@testing-library/react"
import { expect, it } from "vitest"
import { Blob as NodeBlob } from "node:buffer"
import { typedRaster } from "@/lib/raster-blob"
import { professionCopy } from "@/character/appearance/profession-copy"
import builtin from "@/data/cards/builtin-daggerheart.compiled.json"
import expansion from "@/data/cards/preinstalled-hope-fear.json"
import SrdProfessionDescription from "@/components/character-sheet-sections/srd-profession-description"
import type { StandardCard } from "@/card/card-types"

const guardian = builtin.cards.find(c => c.id === "Guardian") as StandardCard

it("uses reference emphasis and compact lists only for unmodified class features", () => {
  const { container, rerender } = render(<SrdProfessionDescription card={guardian} />)
  expect(container.querySelector("em strong")?.textContent).toBe("势不可挡：")
  expect(container.textContent).toContain("「束缚」")
  expect(container.querySelectorAll("li")).toHaveLength(3)
  const edited = { ...guardian, description: "自定义职业特性" }
  rerender(<SrdProfessionDescription card={edited} />)
  expect(container.textContent).toBe(edited.description)
  expect(professionCopy(edited)).toMatchObject({ customRules: true, customHope: false })
  expect(professionCopy({ ...guardian, id: "custom" }).description).toBe(guardian.description)
})

it("keeps the native print artwork for all 13 stock professions", () => {
  const cards = [
    ...builtin.cards.filter(c => c.type === "profession"),
    ...expansion.profession.map(c => ({
      id: c.id, name: c.名称, description: c.职业特性, professionSpecial: { 希望特性: c.希望特性 },
    })),
  ]
  expect(cards).toHaveLength(13)
  for (const card of cards) {
    expect(professionCopy(card as StandardCard), card.name).toMatchObject({
      customRules: false, customHope: false,
    })
  }
})

it("recognizes untyped images from previous ZIP imports without accepting arbitrary content", async () => {
  const image = (body: string) => new NodeBlob([body]) as unknown as Blob
  expect((await typedRaster(image("RIFF1234WEBP"))).type).toBe("image/webp")
  expect((await typedRaster(image("RIFF1234WAVE"))).type).toBe("")
  expect((await typedRaster(image("<svg />"))).type).toBe("")
})
