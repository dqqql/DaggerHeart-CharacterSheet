import type { SheetData } from "@/lib/sheet-data";
import { getDisplayedAttributeValue } from "@/lib/preset-equipment";
import { createProfessionStory } from "@/character/profession-setup/story";

export interface ReferenceFieldBox {
  rect: number[];
  fontSize: number;
  checkbox: boolean;
}
export function referenceValues(sheet: SheetData): Record<string, string> {
  const ancestry = (index: number) =>
    sheet.cards?.[index]?.class || sheet.cards?.[index]?.name || "";
  const first =
    ancestry(2) || sheet.ancestry1Ref?.name || sheet.ancestry1 || "";
  const second =
    ancestry(3) || sheet.ancestry2Ref?.name || sheet.ancestry2 || "";
  const result: Record<string, string> = {
    name: sheet.name,
    ancestry: sheet.mixedAncestryEnabled
      ? [first, second].filter(Boolean).join("＋")
      : first,
    community:
      sheet.communityRef?.name ||
      sheet.cards?.[4]?.name ||
      sheet.community ||
      "",
    subclass: sheet.cards?.[1]?.name
      ? sheet.cards[1].name
      : sheet.subclassRef?.name || sheet.subclass || "",
    level: sheet.level,
    "total.evasion": sheet.evasion ?? "",
    "total.armor": sheet.armorValue ?? String(sheet.armorMax ?? ""),
    "total.major": sheet.minorThreshold ?? "",
    "total.severe": sheet.majorThreshold ?? "",
  };
  const signed = (value: string) =>
    value !== "" && Number.isFinite(Number(value)) && Number(value) >= 0
      ? `+${Number(value)}`
      : value;
  for (const key of [
    "agility",
    "strength",
    "finesse",
    "instinct",
    "presence",
    "knowledge",
  ] as const)
    result[`total.${key}`] = signed(
      getDisplayedAttributeValue(sheet, key, sheet[key]?.value ?? ""),
    );
  for (let i = 0; i < 5; i++) {
    result[`exp.${i + 1}.name`] = sheet.experience[i] ?? "";
    result[`exp.${i + 1}.bonus`] = signed(sheet.experienceValues?.[i] ?? "");
    result[`pack.${i}`] = sheet.inventory[i] ?? "";
  }
  for (const [key, prefix] of Object.entries({
    main: "primaryWeapon",
    off: "secondaryWeapon",
    reserve1: "inventoryWeapon1",
    reserve2: "inventoryWeapon2",
  } as const)) {
    result[key + ".name"] = sheet[`${prefix}Name`] ?? "";
    result[key + ".use"] = sheet[`${prefix}Trait`] ?? "";
    result[key + ".damage"] = sheet[`${prefix}Damage`] ?? "";
    result[key + ".feature"] = sheet[`${prefix}Feature`] ?? "";
  }
  result["armor.name"] = sheet.armorName ?? "";
  result["armor.threshold"] = sheet.armorThreshold ?? "";
  result["armor.rating"] = sheet.armorBaseScore ?? "";
  result["armor.feature"] = sheet.armorFeature ?? "";
  const story =
    sheet.professionStory ?? createProfessionStory(sheet.cards?.[0]);
  for (let i = 0; i < 3; i++) {
    result[`background.${i + 1}`] = story.background[i]?.answer ?? "";
    result[`relationship.${i + 1}`] = story.connections[i]?.answer ?? "";
  }
  return result;
}

export function referenceCheckValue(name: string, sheet: SheetData): boolean {
  let match = name.match(/^track\.(hp|stress|armor)\.(\d+)$/);
  if (match)
    return Boolean(
      (match[1] === "armor"
        ? sheet.armorBoxes
        : sheet[match[1] as "hp" | "stress"])?.[Number(match[2]) - 1],
    );
  match = name.match(/^mark\.(\w+)$/);
  if (match) return Boolean(sheet[match[1] as "agility"]?.checked);
  match = name.match(
    /^guide\.(2|3|4)\.(trait|hp|stress|exp|domain|evasion|subclass|prof|multi)\.(\d+)$/,
  );
  if (match) {
    const row = [
      "trait",
      "hp",
      "stress",
      "exp",
      "domain",
      "evasion",
      "subclass",
      "prof",
      "multi",
    ].indexOf(match[2]);
    const tier = "tier" + (Number(match[1]) - 1);
    const slot = Number(match[3]) - 1;
    const state = sheet.checkedUpgrades;
    // Proficiency and multiclass spend two boxes with one action.
    // Older saves store one flag per row. Never fan it out across repeats.
    const pair = row === 7 || row === 8;
    const key = tier + "-" + row;
    return (
      (pair ? state?.[key]?.[row] : state?.[key + "-" + slot]?.[row]) ??
      ((pair || slot === 0) &&
        (state?.[key]?.[row] ?? state?.[tier]?.[row] ?? false))
    );
  }
  return false;
}

export function referenceFieldLabel(name: string): string {
  const clean = name.replace(/^[12]:/, "");
  const labels: Record<string, string> = {
    name: "姓名",
    ancestry: "种族",
    community: "社群",
    subclass: "子职业",
    level: "等级",
    "total.evasion": "闪避值",
    "total.armor": "护甲值",
    "total.agility": "敏捷",
    "total.strength": "力量",
    "total.finesse": "灵巧",
    "total.instinct": "本能",
    "total.presence": "风度",
    "total.knowledge": "知识",
    "profession.rules": "职业特性（全文）",
    "profession.hope": "希望特性（全文）",
    "story.background": "背景故事（全文）",
    "story.profile": "角色介绍（全文）",
  };
  if (labels[clean]) return labels[clean];
  const parts = clean.split(".");
  if (parts[0] === "pack") return `背包 ${Number(parts[1]) + 1}`;
  if (parts[0] === "exp") return `经历 ${parts[1]}`;
  if (parts[0] === "background") return `背景回答 ${parts[1]}`;
  if (parts[0] === "relationship") return `关系回答 ${parts[1]}`;
  if (name.startsWith("question:"))
    return name.includes("background") ? "背景问题描述" : "关系描述";
  return `${({ main: "主武器", off: "副武器", reserve1: "库存武器一", reserve2: "库存武器二", armor: "护甲" } as Record<string, string>)[parts[0]] ?? "角色"}补充内容`;
}
