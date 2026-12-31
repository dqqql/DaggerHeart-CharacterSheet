import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { CardType, type StandardCard } from "@/card/card-types"
import { useUnifiedCardStore } from "@/card/stores/unified-card-store"
import {
  CardSelectionModal,
  resolveMainProfessionDomains,
} from "@/components/modals/card-selection-modal"
import { useCardFilterStore } from "@/lib/card-filter-store"
import { useSheetStore } from "@/lib/sheet-store"

vi.mock("@/components/modals/display", () => ({
  ContentStates: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  InfiniteCardGrid: ({ cards }: { cards: StandardCard[] }) => (
    <div data-testid="card-grid">{cards.map((card) => card.name).join(",")}</div>
  ),
}))

vi.mock("@/components/modals/card-selection/CardTypeSidebar", () => ({
  CardTypeSidebar: () => <div data-testid="card-type-sidebar" />,
}))

vi.mock("@/components/modals/filters", () => ({
  MultiSelectFilter: ({
    label,
    selected,
    onChange,
  }: {
    label: string
    selected: string[]
    onChange: (next: string[]) => void
  }) => (
    <div>
      <span data-testid={`filter-${label}`}>{selected.join(",")}</span>
      <button type="button" onClick={() => onChange([])}>
        clear-{label}
      </button>
    </div>
  ),
}))

const bardProfessionCard: StandardCard = {
  standarized: true,
  id: "prof-bard",
  name: "吟游诗人",
  type: CardType.Profession,
  description: "",
  class: "吟游诗人",
  cardSelectDisplay: {
    item1: "优雅",
    item2: "典籍",
  },
}

const domainCards: StandardCard[] = [
  {
    standarized: true,
    id: "dom-grace-1",
    name: "优雅之歌",
    type: CardType.Domain,
    description: "",
    class: "优雅",
    level: 1,
    cardSelectDisplay: { item1: "优雅" },
  },
  {
    standarized: true,
    id: "dom-codex-1",
    name: "秘典之书",
    type: CardType.Domain,
    description: "",
    class: "典籍",
    level: 1,
    cardSelectDisplay: { item1: "典籍" },
  },
  {
    standarized: true,
    id: "dom-blade-1",
    name: "利刃突袭",
    type: CardType.Domain,
    description: "",
    class: "利刃",
    level: 1,
    cardSelectDisplay: { item1: "利刃" },
  },
]

describe("resolveMainProfessionDomains", () => {
  it("returns the two profession domains that exist in available options", () => {
    expect(
      resolveMainProfessionDomains({
        ruleSetId: "daggerheart",
        professionRef: { id: "prof-bard", name: "吟游诗人" },
        cards: [bardProfessionCard],
        availableDomains: ["优雅", "典籍", "利刃"],
      }),
    ).toEqual(["优雅", "典籍"])
  })

  it("omits domains not provided by available card packs", () => {
    expect(
      resolveMainProfessionDomains({
        ruleSetId: "daggerheart",
        professionRef: { id: "prof-bard", name: "吟游诗人" },
        cards: [bardProfessionCard],
        availableDomains: ["优雅", "利刃"],
      }),
    ).toEqual(["优雅"])

    expect(
      resolveMainProfessionDomains({
        ruleSetId: "daggerheart",
        professionRef: { id: "prof-bard", name: "吟游诗人" },
        cards: [bardProfessionCard],
        availableDomains: ["利刃"],
      }),
    ).toEqual([])
  })
})

describe("CardSelectionModal domain auto-selection", () => {
  beforeEach(() => {
    useCardFilterStore.setState({
      activeTab: CardType.Domain,
      selectedBatches: [],
      selectedClasses: [],
      selectedLevels: [],
      searchTerm: "",
    })

    useUnifiedCardStore.setState({
      initialized: true,
      loading: false,
      error: null,
      cards: new Map(
        [bardProfessionCard, ...domainCards].map((card) => [card.id, card]),
      ),
      batches: new Map(),
      cardsByRuleSetAndType: new Map(),
      loadCardsByRuleSetAndType: (_ruleSetId, type) => {
        if (type === CardType.Profession) return [bardProfessionCard]
        if (type === CardType.Domain) return domainCards
        return []
      },
      loadAllCards: () => [bardProfessionCard, ...domainCards],
      getAllBatches: () => [],
    })

    useSheetStore.setState((state) => ({
      sheetData: {
        ...state.sheetData,
        ruleSetId: "daggerheart",
        professionRef: { id: "prof-bard", name: "吟游诗人" },
        cards: [bardProfessionCard],
      },
    }))
  })

  it("auto-selects the main profession's two domains on open and allows clearing them", async () => {
    render(
      <CardSelectionModal
        isOpen
        onClose={vi.fn()}
        onSelect={vi.fn()}
        selectedCardIndex={5}
        initialTab={CardType.Domain}
      />,
    )

    await waitFor(() => {
      expect(screen.getByTestId("filter-类别")).toHaveTextContent("优雅,典籍")
    })
    expect(screen.getByTestId("card-grid")).toHaveTextContent("优雅之歌,秘典之书")

    fireEvent.click(screen.getByRole("button", { name: "clear-类别" }))

    await waitFor(() => {
      expect(screen.getByTestId("filter-类别")).toHaveTextContent("")
    })
    expect(screen.getByTestId("card-grid")).toHaveTextContent("优雅之歌,秘典之书,利刃突袭")
  })
})
