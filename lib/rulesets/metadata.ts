import type { RuleSetId } from "@/lib/sheet-data"
import type { RuleSetModule } from "@/lib/rulesets/types"

type RuleSetMetadata = Pick<RuleSetModule, "id" | "label" | "capabilities" | "labels" | "layout">

export const RULE_SET_METADATA = {
  daggerheart: {
    id: "daggerheart",
    label: "原版匕首之心",
    capabilities: {
      mixedAncestry: true,
      ancestryExperience: false,
      secondaryWeapon: true,
      inventoryWeapons: true,
      managedPrimaryWeapon: false,
      extendedCardTypes: true,
      guide: true,
      gmPanel: true,
      characterCode: true,
      officialImagePack: true,
      printPreview: true,
      keyboardPageNavigation: true,
      zootExport: false,
    },
    labels: {
      subclass: "子职业",
      cardLibrary: "匕首之心卡库",
      exportPreview: "DAGGERHEART · 导出预览",
    },
    layout: {
      inventoryRows: 5,
      professionFeaturePlacement: "left",
      hiddenFocusedCardSlots: [],
    },
  },
  "rhodes-island": {
    id: "rhodes-island",
    label: "共赴明日：罗德岛旅记",
    capabilities: {
      mixedAncestry: false,
      ancestryExperience: true,
      secondaryWeapon: false,
      inventoryWeapons: false,
      managedPrimaryWeapon: true,
      extendedCardTypes: false,
      guide: false,
      gmPanel: false,
      characterCode: false,
      officialImagePack: false,
      printPreview: false,
      keyboardPageNavigation: true,
      zootExport: true,
    },
    labels: {
      subclass: "分支",
      cardLibrary: "罗德岛离线卡库",
      exportPreview: "罗德岛终端 · 导出预览",
    },
    layout: {
      inventoryRows: 4,
      professionFeaturePlacement: "right",
      hiddenFocusedCardSlots: [3],
    },
  },
} satisfies Record<RuleSetId, RuleSetMetadata>

export const RULE_SET_LABELS: Record<RuleSetId, string> = {
  daggerheart: RULE_SET_METADATA.daggerheart.label,
  "rhodes-island": RULE_SET_METADATA["rhodes-island"].label,
}
