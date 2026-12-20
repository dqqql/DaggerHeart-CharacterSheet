import { beforeEach, describe, expect, it, vi } from "vitest"

import { CardType } from "@/card/card-types"
import { CHARACTER_SHEET_PAGES, preloadVisibleSheetPages } from "@/components/layout/character-sheet-pages"
import { defaultSheetData } from "@/lib/default-sheet-data"
import {
  clearRegistry,
  getTabPages,
  registerPages,
  resolveVisibleTabValue,
} from "@/lib/page-registry"
import type { RuleSetId, SheetData } from "@/lib/sheet-data"

const loadedPages = vi.hoisted(() => new Set<string>())
vi.mock("@/components/character-sheet-page-two", () => {
  loadedPages.add("page2")
  return { default: () => null }
})
vi.mock("@/components/character-sheet-page-rhodes-relationships", () => {
  loadedPages.add("rhodes-relationships")
  return { default: () => null }
})
vi.mock("@/components/character-sheet-page-card-print", () => {
  loadedPages.add("card-print")
  return { CharacterSheetPageFour: () => null, CharacterSheetPageFive: () => null }
})

function sheetDataFor(ruleSetId: RuleSetId): SheetData {
  return {
    ...defaultSheetData,
    ruleSetId,
    pageVisibility: {
      ...defaultSheetData.pageVisibility!,
      rangerCompanion: true,
      armorTemplate: true,
      adventureNotes: true,
      relationshipQuestions: true,
      beastForms: true,
      martialStances: true,
    },
  }
}

describe("page registry ruleset policies", () => {
  beforeEach(() => {
    clearRegistry()
    registerPages(CHARACTER_SHEET_PAGES)
  })

  it.each(["daggerheart", "rhodes-island"] satisfies RuleSetId[])(
    "shows the first two pages for %s",
    ruleSetId => {
      const pageIds = getTabPages(sheetDataFor(ruleSetId)).map(page => page.id)

      expect(pageIds).toEqual(expect.arrayContaining(["page1", "page2"]))
    },
  )

  it("shows the relationship page only for Rhodes Island", () => {
    expect(getTabPages(sheetDataFor("rhodes-island")).map(page => page.id)).toContain(
      "rhodes-relationships",
    )
    expect(getTabPages(sheetDataFor("daggerheart")).map(page => page.id)).not.toContain(
      "rhodes-relationships",
    )
  })

  it.each(["page3", "page4", "adventure-notes", "beast-forms", "martial-stances"])(
    "shows %s only for Daggerheart",
    pageId => {
      expect(getTabPages(sheetDataFor("daggerheart")).map(page => page.id)).toContain(pageId)
      expect(getTabPages(sheetDataFor("rhodes-island")).map(page => page.id)).not.toContain(pageId)
    },
  )

  it("falls back instead of retaining a selected tab hidden by a ruleset switch", () => {
    const selectedTab = "rhodes-relationships"
    const daggerheartPages = getTabPages(sheetDataFor("daggerheart"))

    expect(resolveVisibleTabValue(selectedTab, daggerheartPages)).toBe("page1")
  })

  it("loads only visible pages when preparing print content for the current ruleset", async () => {
    expect([...loadedPages]).toEqual(["page2"])

    const daggerheart = sheetDataFor("daggerheart")
    await preloadVisibleSheetPages({ ...daggerheart, pageVisibility: defaultSheetData.pageVisibility })
    expect([...loadedPages]).toEqual(["page2"])

    const rhodes = sheetDataFor("rhodes-island")
    const printableCard = { ...rhodes.cards[0], id: "fixture", name: "fixture", type: CardType.Domain }
    await preloadVisibleSheetPages({ ...rhodes, inventory_cards: [printableCard] })
    expect(loadedPages).toEqual(new Set(["page2", "rhodes-relationships", "card-print"]))
  })
})
