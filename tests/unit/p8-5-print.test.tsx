import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { ReferenceSheet } from "@/components/print/reference-sheet";
import { renderDocument } from "@/character/print-reference/document";
import { createDefaultSheetData } from "@/lib/default-sheet-data";
import { standaloneHTML } from "@/character/print-reference/files";

it("prints all 15 used HP of 16 and stress through slot 18 in the SRD form", () => {
  const sheet = createDefaultSheetData();
  sheet.hpMax = 16;
  sheet.stressMax = 18;
  sheet.hp = Array.from({ length: 18 }, (_, i) => i < 15);
  sheet.stress = Array.from({ length: 18 }, (_, i) => i === 17);
  const { container } = render(
    <ReferenceSheet sheet={sheet} id="bard" page={1} onOverflow={() => {}} />,
  );
  const slots = container.querySelectorAll(".reference-marks [data-track] > g");
  expect(slots).toHaveLength(34);
  expect(
    container.querySelectorAll(
      ".reference-marks [data-track] > g .reference-tick",
    ),
  ).toHaveLength(16);
  expect(slots[14].querySelector(".reference-tick")).toBeTruthy();
  expect(slots[15].querySelector(".reference-tick")).toBeNull();
  expect(slots[33].querySelector(".reference-tick")).toBeTruthy();
});

it.each([false, true])("prints custom-profession pages in the neutral form with overflow %s", async (overflow) => {
  const sheet = createDefaultSheetData();
  sheet.name = "自定义职业导出测试";
  const dataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  sheet.characterImage = dataUrl;
  const description = "**工具箱**\n\n- 保留 *工具*\n- 保留列表\n\n[center]工匠[/center]";
  sheet.cards[0] = {
    ...sheet.cards[0],
    id: "pb:synthetic:warrior",
    type: "profession",
    name: "魔器师",
    description,
    professionSpecial: {
      起始生命: 6,
      起始闪避: 10,
      起始物品: "精修工具",
      希望特性: "**奇迹工具**：花费 3 希望点。[checkbox:2]",
    },
  };
  sheet.cards[1] = {
    ...sheet.cards[1],
    type: "subclass",
    name: "符文工坊",
    imageUrl: dataUrl,
  };
  sheet.knowledge!.spellcasting = true;
  sheet.hopeMax = 8;
  sheet.hp = [true];
  sheet.checkedUpgrades = { ...sheet.checkedUpgrades!, "tier1-0-0": { 0: true } };
  sheet.characterBackground = "来自海边的工匠。";
  const doc = document.implementation.createHTMLDocument();
  Object.defineProperty(doc, "images", { value: [] });
  const fonts = { load: async () => [], ready: Promise.resolve() };
  const original = Object.getOwnPropertyDescriptor(document, "fonts");
  Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
  Object.defineProperty(doc, "fonts", { value: fonts, configurable: true });
  const paths: string[] = [];
  vi.stubGlobal("fetch", async (url: URL) => {
    paths.push(url.pathname);
    if (!/^\/print-templates\/neutral-[12]\.webp$/.test(url.pathname)) {
      return new Response(null, { status: 404 });
    }
    const data = readFileSync("public" + url.pathname);
    return new Response(new Blob([new Uint8Array(data)], { type: "image/webp" }));
  });
  vi.spyOn(HTMLImageElement.prototype, "decode").mockResolvedValue(undefined);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, 0, 200, this.classList.contains("paper") ? 1000 : 100);
  });
  if (overflow) {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (this: HTMLElement) {
      return this.dataset.referenceField === "1:profession.rules" ? 500 : 0;
    });
  }
  try {
    let pages!: HTMLElement[];
    await act(async () => {
      pages = await renderDocument(doc, sheet, ["front", "back", "focus"], false, new AbortController().signal);
    });
    expect(pages).toHaveLength(overflow ? 4 : 3);
    expect(paths).toEqual(["/print-templates/neutral-1.webp", "/print-templates/neutral-2.webp"]);
    const front = pages[0];
    const back = pages.at(-2)!;
    const focus = pages.at(-1)!;
    for (const page of [front, back]) {
      expect(page.querySelector(".reference-sheet.reference-neutral")).toBeTruthy();
      expect(page.querySelector(".reference-background")?.getAttribute("src")).toMatch(/^data:image\/webp;base64,/);
      expect(page.textContent).toContain("魔器师");
      expect(page.textContent).toContain("符文工坊");
      expect(page.textContent).not.toMatch(/战士|借机攻击|战斗专训/);
      expect(page.querySelector('[data-reference-field^="question:"]')).toBeNull();
    }
    expect(front.querySelector("[data-track=hp] .reference-tick")).toBeTruthy();
    expect(front.querySelector('[data-reference-field="1:profession.hope"]')?.textContent).toContain("奇迹工具");
    expect(front.textContent).toContain("施法属性");
    expect(back.querySelector(".reference-marks .reference-tick")).toBeTruthy();
    expect(back.querySelector(".reference-character-portrait img")?.getAttribute("src")).toBe(dataUrl);
    expect(back.textContent).toContain("精修工具");
    expect(back.textContent).toContain("来自海边的工匠。");
    expect(focus.querySelector(".card-art img")?.getAttribute("src")).toBe(dataUrl);
    expect(focus.querySelector(".reference-neutral")).toBeNull();
    const rules = overflow ? pages[1] : front;
    if (overflow) {
      expect(front.querySelector('[data-reference-field="1:profession.rules"]')?.textContent).toBe("见补充页");
      expect(rules.classList.contains("reference-neutral")).toBe(true);
      expect(rules.querySelector("h2")?.textContent).toBe("职业特性（全文）");
    }
    expect(rules.querySelectorAll("li")).toHaveLength(2);
    expect(rules.querySelector("em")?.textContent).toBe("工具");
    expect(rules.querySelector(".centered")?.textContent).toBe("工匠");
    expect(rules.textContent).not.toMatch(/\*\*|\[center\]|\[checkbox/);
    const offline = new DOMParser().parseFromString(standaloneHTML(sheet, "", doc.body.innerHTML), "text/html");
    expect(offline.body.innerHTML).toBe(doc.body.innerHTML);
    expect(offline.querySelector("strong")?.textContent).toBe("奇迹工具");
    expect(sheet.cards[0].description).toBe(description);
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (original) Object.defineProperty(document, "fonts", original);
    else Reflect.deleteProperty(document, "fonts");
  }
});

async function printCard(
  long = false,
  description?: string,
  variant?: "private" | "legacy",
  inventoryCount = 0,
) {
  const sheet = createDefaultSheetData();
  sheet.cards[1] = {
    ...sheet.cards[1],
    type: "domain",
    name: "漂浮",
    level: 2,
    class: "奥术",
    cardSelectDisplay: {
      item1: "奥术",
      item2: "法术",
      item3: "RC.0",
      item4: "LV.2",
    },
    description:
      description ??
      "**施法**\n\n- 选择目标\n- 保留 *效果*\n\n[center]结尾[/center]",
  };
  if (variant)
    Object.assign(sheet.cards[1], {
      type: "variant",
      id: variant === "private" ? "sheet-custom-lantern" : "legacy-lantern",
      variantSpecial: { realType: "法器" },
      cardSelectDisplay: {
        item1: "法器",
        item2: "灯",
        item3: "RC.9",
        item4: variant === "private" ? "RC.0" : "",
      },
    });
  sheet.inventory_cards = Array.from({ length: inventoryCount }, (_, i) => ({
    ...sheet.cards[1], name: "库存" + i,
  }));
  const doc = document.implementation.createHTMLDocument();
  Object.defineProperty(doc, "images", { value: [] });
  const fonts = { load: async () => [], ready: Promise.resolve() };
  const original = Object.getOwnPropertyDescriptor(document, "fonts");
  Object.defineProperty(document, "fonts", {
    value: fonts,
    configurable: true,
  });
  Object.defineProperty(doc, "fonts", { value: fonts, configurable: true });
  if (long) {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.classList.contains("card") ? 500 : 0;
      },
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return new DOMRect(
          0,
          0,
          200,
          this.classList.contains("paper") ? 1000 : 100,
        );
      },
    );
  }
  try {
    let pages!: HTMLElement[];
    await act(async () => {
      pages = await renderDocument(
        doc,
        sheet,
        inventoryCount ? ["focus", "inventory"] : ["focus"],
        true,
        new AbortController().signal,
      );
    });
    return pages;
  } finally {
    vi.restoreAllMocks();
    if (original) Object.defineProperty(document, "fonts", original);
    else Reflect.deleteProperty(document, "fonts");
  }
}

it.each([false, true])(
  "prints formatted cards with deduplicated metadata, supplemental page %s",
  async (long) => {
    const pages = await printCard(long);
    expect(pages).toHaveLength(long ? 2 : 1);
    const page = pages.at(-1)!;
    expect(page.querySelector(".card-body strong")?.textContent).toBe("施法");
    expect(page.querySelectorAll("li")).toHaveLength(2);
    expect(page.textContent).toContain("结尾");
    expect(page.textContent).toContain("等级 2");
    expect(page.textContent).toContain("回想费用 0");
    expect(page.textContent?.match(/奥术/g)).toHaveLength(1);
    expect(page.textContent).toContain("法术");
    expect(page.textContent).toContain("领域");
    expect(page.textContent).not.toMatch(/\*\*|RC\.|LV\.|\[center\]/);
  },
);

it("keeps formatted text across supplementary page breaks", async () => {
  const text = "✍️星辉🌕".repeat(1300);
  const pages = await printCard(true, "**" + text + "**");
  expect(pages.length).toBeGreaterThan(2);
  expect(
    pages
      .slice(1)
      .map((page) => page.querySelector(".card-body strong")?.textContent)
      .join(""),
  ).toBe(text);
});

it("prints private type and cost without discarding the third user tag", async () => {
  const [page] = await printCard(
    false,
    "<strong>提灯</strong><br>[checkbox:2]",
    "private",
  );
  expect(page.querySelector(".card-meta")?.textContent).toBe(
    "法器 · 奥术 · 灯 · RC.9 · 等级 2 · 回想费用 0",
  );
  expect(page.querySelector("strong")?.textContent).toBe("提灯");
  expect(page.textContent).toContain("□□");
});

it("does not repeat the legacy variant recall tag", async () => {
  const [page] = await printCard(false, "旧灯", "legacy");
  expect(page.querySelector(".card-meta")?.textContent).toBe(
    "法器 · 奥术 · 灯 · 等级 2 · 回想费用 9",
  );
});

it("shares a nine-card sheet across focus and inventory without extra pages", async () => {
  const pages = await printCard(false, undefined, undefined, 9);
  expect(pages).toHaveLength(2);
  expect(pages[0].querySelectorAll(".text-card")).toHaveLength(9);
  expect(pages[0].querySelector("h2")?.textContent).toBe("漂浮");
  expect(pages[1].querySelector("h2")?.textContent).toBe("库存8");
});

it("keeps card title and description alongside artwork in image mode for SRD cards", async () => {
  const sheet = createDefaultSheetData();
  const dataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  sheet.cards[1] = {
    ...sheet.cards[1],
    type: "domain",
    name: "凋零一击",
    level: 1,
    class: "恐怖",
    imageUrl: dataUrl,
    cardSelectDisplay: { item1: "恐怖", item2: "法术", item3: "RC.1", item4: "LV.1" },
    description: "造成额外魔法伤害。",
  };
  const doc = document.implementation.createHTMLDocument();
  Object.defineProperty(doc, "images", { value: [] });
  const fonts = { load: async () => [], ready: Promise.resolve() };
  const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
  Object.defineProperty(doc, "fonts", { value: fonts, configurable: true });
  Object.defineProperty(document, "fonts", { value: fonts, configurable: true });
  const decodeSpy = vi
    .spyOn(HTMLImageElement.prototype, "decode")
    .mockResolvedValue(undefined);
  try {
    let pages!: HTMLElement[];
    await act(async () => {
      pages = await renderDocument(
        doc,
        sheet,
        ["focus"],
        false,
        new AbortController().signal,
      );
    });
    expect(pages).toHaveLength(1);
    const card = pages[0].querySelector(".card.has-art");
    expect(card).toBeTruthy();
    expect(card?.querySelector(".card-art img")?.getAttribute("src")).toBe(dataUrl);
    expect(card?.querySelector("h2")?.textContent).toBe("凋零一击");
    expect(card?.textContent).toContain("造成额外魔法伤害。");
  } finally {
    decodeSpy.mockRestore();
    if (originalFonts) Object.defineProperty(document, "fonts", originalFonts);
    else Reflect.deleteProperty(document, "fonts");
  }
});
