import { createEmptyCard, type StandardCard } from "@/card/card-types"
import { createProfessionStory } from "@/character/profession-setup/story"
import { adjustHpMax } from "./growth-data"
import type { SheetCardReference, SheetData } from "./sheet-data"

export const basicSupplies = "一支火把、50 英尺长的绳索、基本补给品。"

export function changeProfession(data: SheetData, ref?: SheetCardReference, card?: StandardCard): Partial<SheetData> {
  const id = ref?.id ?? ""
  if (id === (data.professionRef?.id || data.profession || "") || (id && card?.id !== id)) return {}
  const cards = [...data.cards]
  const oldBase = cards[0]?.professionSpecial?.起始生命 ?? 6
  const newBase = card?.professionSpecial?.起始生命 ?? 6
  cards[0] = card ?? createEmptyCard()
  cards[1] = createEmptyCard()

  const inventory = [...data.inventory]
  const item = card?.professionSpecial?.起始物品?.trim()
  const fixedItem = item && !/或|选择|任选|二选|自选|\//.test(item) ? item : ""
  if (card && !inventory[0]?.trim() && !inventory.includes(basicSupplies)) inventory[0] = basicSupplies
  if (inventory[2] && inventory[2] === data.growth?.fixedItem) inventory[2] = ""
  const fillItem = fixedItem && !inventory[2]?.trim() && !inventory.includes(fixedItem)
  if (fillItem) inventory[2] = fixedItem

  // Keep each answered or edited question together with its original text.
  const previous = data.professionStory
  const priorTemplate = createProfessionStory(data.cards[0])
  const story = createProfessionStory(card)
  if (previous) {
    story.connectionsMode = previous.connectionsMode
    story.backgroundMode = previous.backgroundMode
    for (const group of ["background", "connections"] as const) {
      previous[group].forEach((row, i) => {
        if (row.answer.trim() || (row.question && row.question !== priorTemplate[group][i]?.question)) {
          story[group][i] = row
        }
      })
    }
  }
  const growth = { ...data.growth, fixedItem: fillItem ? fixedItem : undefined }
  return {
    cards, inventory,
    profession: id, professionRef: ref ?? { id: "", name: "" },
    subclass: "", subclassRef: { id: "", name: "" },
    professionStory: story,
    growth,
    hpMax: adjustHpMax(data.hpMax ?? oldBase, newBase - oldBase, growth),
  }
}
