import { createElement, lazy, Suspense, useState, type ComponentType } from "react"
import { isEmptyCard } from "@/card/card-types"
import CharacterSheetPageTwo from "@/components/character-sheet-page-two"
import CharacterSheet from "@/components/character-sheet"
import { getVisiblePages, type PageDefinition } from "@/lib/page-registry"
import type { SheetData } from "@/lib/sheet-data"

function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  let LoadedPage: ComponentType | undefined
  const preload = async () => {
    const module = await load()
    LoadedPage = module.default
    return module
  }
  const LazyPage = lazy(preload)

  return Object.assign(function SheetPage() {
    const [preloaded] = useState(() => LoadedPage)
    if (preloaded) return createElement(preloaded)
    return createElement(
      Suspense,
      { fallback: createElement("div", { role: "status" }, "正在加载页面...") },
      createElement(LazyPage),
    )
  }, { preload })
}

export async function preloadVisibleSheetPages(sheetData: SheetData) {
  await Promise.all(getVisiblePages(sheetData).map(({ component }) => {
    if ("preload" in component && typeof component.preload === "function") {
      return component.preload()
    }
  }))
}

const loadCardPrintPages = () => import("@/components/character-sheet-page-card-print")

export const CHARACTER_SHEET_PAGES = [
  {
    id: "page1",
    label: "第一页",
    component: CharacterSheet,
    printClass: "page-one",
    visibility: { type: "always" },
    printOrder: 1,
    showInTabs: true,
  },
  {
    id: "page2",
    label: "第二页",
    component: CharacterSheetPageTwo,
    printClass: "page-two",
    visibility: { type: "always" },
    printOrder: 2,
    showInTabs: true,
  },
  {
    id: "rhodes-relationships",
    label: "关系与问题",
    component: lazyPage(() => import("@/components/character-sheet-page-rhodes-relationships")),
    printClass: "page-rhodes-relationships",
    ruleSetIds: ["rhodes-island"],
    visibility: { type: "config", configKey: "relationshipQuestions" },
    printOrder: 3,
    showInTabs: true,
  },
  {
    id: "page3",
    label: "游侠伙伴",
    component: lazyPage(() => import("@/components/character-sheet-page-ranger-companion")),
    printClass: "page-three",
    ruleSetIds: ["daggerheart"],
    visibility: { type: "config", configKey: "rangerCompanion" },
    printOrder: 4,
    showInTabs: true,
  },
  {
    id: "page4",
    label: "主板扩展",
    component: lazyPage(() => import("@/components/character-sheet-page-iknis")),
    printClass: "page-iknis",
    ruleSetIds: ["daggerheart"],
    visibility: { type: "config", configKey: "armorTemplate" },
    printOrder: 5,
    showInTabs: true,
  },
  {
    id: "adventure-notes",
    label: "冒险笔记",
    component: lazyPage(() => import("@/components/character-sheet-page-adventure-notes")),
    printClass: "page-adventure-notes",
    ruleSetIds: ["daggerheart"],
    visibility: { type: "config", configKey: "adventureNotes" },
    printOrder: 6,
    showInTabs: true,
  },
  {
    id: "beast-forms",
    label: "野兽形态",
    component: lazyPage(() => import("@/components/character-sheet-page-beast-forms")),
    printClass: "page-beast-forms",
    ruleSetIds: ["daggerheart"],
    visibility: { type: "config", configKey: "beastForms" },
    printOrder: 7,
    showInTabs: true,
  },
  {
    id: "martial-stances",
    label: "武术架势",
    component: lazyPage(() => import("@/components/character-sheet-page-martial-stances")),
    printClass: "page-martial-stances",
    ruleSetIds: ["daggerheart"],
    visibility: { type: "config", configKey: "martialStances" },
    printOrder: 8,
    showInTabs: true,
  },
  {
    id: "focused-cards",
    label: "配置卡组",
    component: lazyPage(() => loadCardPrintPages().then(mod => ({ default: mod.CharacterSheetPageFour }))),
    printClass: "page-four",
    visibility: {
      type: "data",
      dataCheck: data =>
        !!data.cards?.slice(1).some(card => card && !isEmptyCard(card)),
    },
    printOrder: 9,
    showInTabs: false,
  },
  {
    id: "inventory-cards",
    label: "宝库卡组",
    component: lazyPage(() => loadCardPrintPages().then(mod => ({ default: mod.CharacterSheetPageFive }))),
    printClass: "page-five",
    visibility: {
      type: "data",
      dataCheck: data =>
        !!data.inventory_cards?.some(card => card && !isEmptyCard(card)),
    },
    printOrder: 10,
    showInTabs: false,
  },
] satisfies readonly PageDefinition[]
