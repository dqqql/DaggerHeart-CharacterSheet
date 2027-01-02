import { describe, expect, it } from "vitest";
import { createDefaultSheetData } from "@/lib/default-sheet-data";
import { extractCharacterDataFromHTML } from "@/lib/html-importer";
import { validateJSONCharacterData } from "@/lib/character-data-validator";
import { referenceCheckValue } from "@/character/print-reference/model";
import {
  defaults,
  genericBack,
  genericFront,
  deck,
  printValues,
} from "@/character/print-reference/pages";
import { standaloneHTML } from "@/character/print-reference/files";
import { portableSheet } from "@/character/storage/portable";
import { resolveProfessionThemeId } from "@/character/appearance/theme";
import legacy from "../fixtures/legacy-sheet.json";

describe("P6 output independent of mounted editor pages", () => {
  it("maps individual, repeated and paired marks to the actual SRD templates", () => {
    const sheet = createDefaultSheetData();
    sheet.checkedUpgrades = {
      tier1: {},
      tier2: {},
      tier3: {},
      "tier1-0-2": { 0: true },
      "tier1-1-1": { 1: true },
      "tier1-5-0": { 5: true },
      "tier2-7": { 7: true },
      "tier3-8": { 8: true },
    };
    const checked = (key: string) => referenceCheckValue("guide." + key, sheet);
    expect(
      [
        "2.trait.1",
        "2.trait.2",
        "2.trait.3",
        "2.hp.1",
        "2.hp.2",
        "2.evasion.1",
      ].map(checked),
    ).toEqual([false, false, true, false, true, true]);
    expect(
      ["3.prof.1", "3.prof.2", "4.multi.1", "4.multi.2"].every(checked),
    ).toBe(true);
    expect(checked("4.prof.1")).toBe(false);
    expect(
      genericBack(sheet)
        .map((x) => x[1])
        .join(""),
    ).toContain("□□■");
  });
  it("reads legacy flags once and respects explicit clears", () => {
    const sheet = createDefaultSheetData();
    sheet.checkedUpgrades = {
      tier1: { 0: true, 5: true },
      tier2: { 7: true },
      tier3: {},
      "tier1-5-0": { 5: false },
    };
    expect(
      ["2.trait.1", "2.trait.2", "2.evasion.1", "3.prof.1", "3.prof.2"].map(
        (k) => referenceCheckValue("guide." + k, sheet),
      ),
    ).toEqual([true, false, false, true, true]);
  });
  it("keeps selection local, omits empty groups and only skips the profession in focus", () => {
    const a = createDefaultSheetData(),
      b = createDefaultSheetData();
    const card = {
      ...a.cards[0],
      id: "homebrew",
      name: "吟游诗人",
      type: "profession",
      description: "独有职业文本",
    };
    a.cards[0] = card;
    a.inventory_cards = [card];
    a.pageVisibility = { ...a.pageVisibility!, beastForms: true };
    expect(defaults(a)).toEqual(["front", "back", "inventory", "beastForms"]);
    expect(defaults(b)).toEqual(["front", "back"]);
    expect(resolveProfessionThemeId(card)).toBeUndefined();
    expect(genericFront(printValues(a)).flat()).toContain(card.description);
    a.cards.push({ ...card, name: "另一张" });
    expect(deck(a, "focus").map((c) => c.name)).toEqual(["另一张"]);
    expect(deck(a, "inventory")).toEqual([card]);
  });
  it("omits empty custom-front sections without dropping populated equipment", () => {
    const sheet = createDefaultSheetData();
    sheet.primaryWeaponName = "刻刀";
    sheet.primaryWeaponFeature = "**精准**：保留特性。";
    expect(genericFront(sheet).map(([label]) => label)).toEqual([
      "角色", "属性", "防御与资源", "主武器",
    ]);
    expect(genericFront(sheet).find(([label]) => label === "主武器")?.[1])
      .toContain("**精准**：保留特性。");
  });
  it("round-trips private pages and extensions as data without executing markup", () => {
    const sheet = {
      ...createDefaultSheetData(),
      name: '中文 "引号"\n</script><script>throw 1</script>',
      adventureNotes: { backstory: "未选笔记" },
      roomCode: "private-room",
      characterId: "local-only",
      extra: { label: "**粗体** } ; {" },
    };
    const html = standaloneHTML(sheet, "", "<section>仅背面</section>");
    expect(html).not.toContain("</script><script>");
    expect(html).not.toContain("private-room");
    expect(html).not.toContain("local-only");
    expect(html.split("<body>")[1]).not.toContain("未选笔记");
    for (const data of [
      extractCharacterDataFromHTML(html).data,
      validateJSONCharacterData(JSON.stringify(portableSheet(sheet))).data,
    ]) {
      expect(data).toMatchObject({
        name: sheet.name,
        adventureNotes: sheet.adventureNotes,
        extra: sheet.extra,
      });
    }
  });
  it("accepts current HTML and JSON saves", () => {
    const data = { ...createDefaultSheetData(), ...legacy };
    const json = JSON.stringify(data);
    const html =
      '<title>Daggerheart</title><meta data-exporter="daggerheart-character-sheet"><script>window.characterData = ' +
      json +
      ";</script>";
    expect(extractCharacterDataFromHTML(html).data?.name).toBe(data.name);
    expect(validateJSONCharacterData(json).data?.name).toBe(data.name);
  });
});
