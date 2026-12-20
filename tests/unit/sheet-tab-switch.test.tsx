import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { PageDisplay } from "@/components/layout/page-display"
import type { PageDefinition } from "@/lib/page-registry"

vi.mock("@/components/ui/page-visibility-dropdown", () => ({ PageVisibilityDropdown: () => null }))

const visibleTabs: PageDefinition[] = ["page1", "page2"].map((id, index) => ({
  id, label: index ? "第二页" : "第一页", component: () => <div>{id}</div>,
  visibility: { type: "always" }, printOrder: index, printClass: id,
}))

describe("sheet tab switching without animation events", () => {
  it.each(["desktop", "mobile", "spread"])("keeps only the selected sheet per column (%s)", mode => {
    const props = {
      visibleTabs, isMobile: mode === "mobile", isDualPageMode: mode === "spread",
      ruleSetId: "daggerheart" as const, leftPageId: "page1", rightPageId: "page2",
      onSetLeftTab: vi.fn(), onSetRightTab: vi.fn(), onSetCurrentTab: vi.fn(),
      onSwitchToPrevPage: vi.fn(), onSwitchToNextPage: vi.fn(),
    }
    const view = (value: string) => (
      <PageDisplay {...props} currentTabValue={value} leftTabValue={value}
        rightTabValue={value === "page1" ? "page2" : "page1"} />
    )
    const { rerender } = render(view("page1"))
    for (const value of ["page2", "page1", "page2"]) {
      rerender(view(value))
      const panels = screen.getAllByRole("tabpanel", { hidden: true })
      const expected = mode === "spread" ? [value, value === "page1" ? "page2" : "page1"] : [value]
      expect(panels.map(panel => panel.dataset.sheetTab)).toEqual(expected)
      expect(panels.map(panel => panel.textContent)).toEqual(expected)
    }
  })
})
