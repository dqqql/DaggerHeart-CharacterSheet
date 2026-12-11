import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"

import { rhodesIslandCatalog } from "@/data/rhodes-island"
import { ExperienceSection } from "@/components/character-sheet-sections/experience-section"

import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { useSheetStore } from "@/lib/sheet-store"

describe("Rhodes Island ancestry experience field", () => {
  beforeEach(() => {
    const ancestry = rhodesIslandCatalog.ancestries[0]
    useSheetStore.setState({
      sheetData: {
        ...createDefaultSheetData("rhodes-island"),
        ancestry1Ref: { id: ancestry.id, name: ancestry.name },
        ancestryExperience: [""],
        ancestryExperienceValues: ["2"],
      },
    })
  })

  it("uses the first recommended experience as a gray input hint", () => {
    render(<ExperienceSection />)
    const input = screen.getByLabelText("种族经历")
    const recommendation = rhodesIslandCatalog.ancestries[0].recommendedExperiences[0]
    const placeholder = `推荐：${rhodesIslandCatalog.ancestries[0].recommendedExperiences
      .map((item) => `${item.name} +${item.value}`)
      .join(" / ")}`

    expect(input).toHaveAttribute("placeholder", placeholder)
    expect(input).toHaveAttribute("data-export-default-value", recommendation.name)
    expect(screen.getByLabelText("种族经历加值")).toHaveAttribute(
      "data-export-default-value",
      String(recommendation.value),
    )
    expect(screen.queryByLabelText("查看推荐经历")).not.toBeInTheDocument()

    fireEvent.change(input, { target: { value: "玩家自定义经历" } })
    expect(useSheetStore.getState().sheetData.ancestryExperience).toEqual(["玩家自定义经历"])
  })
})
