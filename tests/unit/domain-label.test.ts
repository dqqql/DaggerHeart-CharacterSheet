import { describe, expect, it } from "vitest"
import { CardType, type StandardCard } from "@/card/card-types"
import { getDomainCardLabel } from "@/card/display/domain-label"

describe("getDomainCardLabel", () => {
  it("resolves Dread domain banner asset for 恐怖 domain cards", () => {
    const card: StandardCard = {
      standarized: true,
      id: "dread-test",
      name: "凋零一击",
      type: CardType.Domain,
      class: "恐怖",
      level: 1,
      cardSelectDisplay: { item1: "恐怖", item2: "法术", item3: "RC.1", item4: "LV.1" },
    }

    expect(getDomainCardLabel(card)).toMatchObject({
      id: "dread",
      name: "恐怖",
      level: "1",
      asset: "/domain-labels/dread.png",
    })
  })
})
