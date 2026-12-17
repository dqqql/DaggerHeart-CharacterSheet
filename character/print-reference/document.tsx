import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { ReactNode } from "react";
import type { SheetData } from "@/lib/sheet-data";
import { getCardImageUrlAsync } from "@/lib/utils";
import { resolveProfessionThemeId } from "../appearance/theme";
import {
  ReferenceSheet,
  type PrintOverflow,
} from "@/components/print/reference-sheet";
import { ReferenceCompanionSheet } from "@/components/print/reference-companion";
import presets from "@/data/character/profession-presets.json";
import { cardBody, prefixRange } from "./card-body";
import { referenceCSS } from "./style";
import {
  groups,
  printValues,
  genericFront,
  genericBack,
  appendix,
  deck,
  type Group,
  type Block,
} from "./pages";

const font = "/print-templates/form-ink.woff2";
const css =
  referenceCSS +
  `
@font-face{font-family:"Reference Ink";src:url("${font}") format("woff2")}
@page{size:A4;margin:0}
*{box-sizing:border-box}
body{margin:0;background:#e6e4df;color:#272b29;font:11pt/1.45 "Reference Ink",sans-serif}
.paper{width:210mm;height:297mm;overflow:hidden;background:white;margin:0 auto 4mm;position:relative;break-inside:avoid}
.paper:last-child{margin-bottom:0}
.sheet-print-mono .paper{filter:grayscale(1)}
.flow{padding:12mm 13mm 14mm}
h1{margin:0 0 6mm;padding-bottom:3mm;border-bottom:2px solid #365449;font:700 18pt/1.25 sans-serif;color:#365449}
h2{font:700 11pt/1.4 sans-serif;color:#365449;margin:0 0 1mm}
article{border-left:2pt solid #c3ae86;padding:1.5mm 3mm;margin-bottom:3mm;overflow-wrap:anywhere;white-space:pre-wrap}
article:last-of-type{margin-bottom:0}
article>div{min-height:5mm}
footer{position:absolute;bottom:6mm;right:13mm;color:#626865;font:9pt sans-serif}
.cards{display:grid;grid-template-columns:repeat(3,60mm);gap:4mm 2mm}
.card{height:83mm;padding:4mm 3mm;border:1px solid #92836e;border-radius:3mm;font-size:10pt;line-height:1.35;overflow:hidden;overflow-wrap:anywhere;white-space:pre-wrap}
.card-body{white-space:normal}
.card-body p,.card-body blockquote,.card-body ul,.card-body ol,.card-body pre,.card-body :is(h1,h2,h3,h4,h5,h6){margin:0 0 .3em}
.card-body ul,.card-body ol{padding-left:1.5em}
.card-body blockquote{border-left:2px solid #92836e;padding-left:.6em}
.card-body pre{white-space:pre-wrap}
.card-body :is(h1,h2,h3,h4,h5,h6){font:bold 1em/1.35 sans-serif;padding:0;border:0}
.card-body .centered{text-align:center}
.card-meta{color:#365449;margin-bottom:.4em}
.card img{width:100%;height:100%;object-fit:contain}
.avatar{float:right;width:36mm;height:36mm;object-fit:contain;margin-left:5mm}
@media print{html,body{background:white;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.paper{margin:0;break-after:page}.paper:last-child{break-after:auto}}
`;

export async function inline(url: string, signal: AbortSignal) {
  if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(url)) return url;
  const resolved = new URL(url, location.href);
  if (!["http:", "https:", "blob:"].includes(resolved.protocol))
    throw new Error("图片地址不可用");
  const response = await fetch(resolved, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  });
  if (!response.ok) throw new Error("无法读取打印资源");
  const blob = await response.blob();
  if (url !== font && !/^image\/(png|jpeg|webp|gif)$/i.test(blob.type))
    throw new Error("不支持的图片");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function raster(url: string | undefined, signal: AbortSignal) {
  if (!url || url.includes("/empty-card.")) return "";
  try {
    const img = new Image();
    img.src = await inline(url, signal);
    await img.decode();
    return img.src;
  } catch {
    signal.throwIfAborted();
    return "";
  }
}

// Use the actual A4 box and loaded font for every split. A block that fits
// on a fresh page stays intact. Split oversized blocks at Unicode boundaries.
function flow(
  doc: Document,
  group: Group,
  blocks: (Block | [string, HTMLElement])[],
  extra = false,
  portrait = "",
) {
  const title = groups[group] + (extra ? " · 补充页" : "");
  function start() {
    const page = paper(doc, group);
    page.classList.add("flow");
    page.append(element(doc, "h1", title));
    if (portrait) {
      const image = doc.createElement("img");
      image.className = "avatar";
      image.src = portrait;
      page.append(image);
      portrait = "";
    }
    return page;
  }
  let page = start();
  for (const [label, value] of blocks) {
    const rich = typeof value === "string" ? undefined : value;
    let chars = Array.from(
        typeof value === "string" ? value : (value.textContent ?? ""),
      ),
      continued = false;
    do {
      const block = element(doc, "article"),
        heading = element(doc, "h2", label + (continued ? "（续）" : "")),
        body = element(doc, "div");
      block.append(heading, body);
      page.append(block);
      const fits = () =>
        block.getBoundingClientRect().bottom <=
        page.getBoundingClientRect().bottom - 55;
      function show(count: number) {
        const text = chars.slice(0, count).join("");
        if (!rich) body.textContent = text;
        else
          body.replaceChildren(
            count >= chars.length
              ? rich.cloneNode(true)
              : prefixRange(rich, text.length).cloneContents(),
          );
      }
      show(Math.min(chars.length, 6000));
      if (
        (chars.length > 6000 || !fits()) &&
        page.querySelectorAll("article").length > 1
      ) {
        page = start();
        page.append(block);
      }
      let count = Math.min(chars.length, 6000);
      if (!fits()) {
        let low = 0,
          high = count;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          show(mid);
          if (fits()) low = mid;
          else high = mid - 1;
        }
        if (!low) throw new Error("补充页标题过长，无法排版");
        count = low;
        show(count);
      }
      if (rich && count < chars.length)
        prefixRange(
          rich,
          chars.slice(0, count).join("").length,
        ).deleteContents();
      chars = chars.slice(count);
      continued = true;
      if (chars.length) page = start();
    } while (chars.length);
  }
}

function element(doc: Document, tag: string, text = "") {
  const el = doc.createElement(tag);
  el.textContent = text;
  return el;
}
function paper(doc: Document, group: Group) {
  const page = element(doc, "section");
  page.className = "paper";
  page.dataset.group = group;
  doc.body.append(page);
  return page;
}

async function cards(
  doc: Document,
  s: SheetData,
  key: "focus" | "inventory",
  text: boolean,
  signal: AbortSignal,
) {
  const extra: [string, HTMLElement][] = [];
  let grid: HTMLElement;
  for (const [i, c] of deck(s, key).entries()) {
    signal.throwIfAborted();
    if (i % 9 === 0) {
      const page = paper(doc, key);
      page.classList.add("flow");
      grid = element(doc, "div");
      grid.className = "cards";
      page.append(element(doc, "h1", groups[key]), grid);
    }
    const box = element(doc, "div");
    box.className = "card";
    grid!.append(box);
    if (
      !text &&
      !c.editedInSheet &&
      (!c.originalCard ||
        (c.originalCard.description === c.description &&
          c.originalCard.name === c.name))
    ) {
      let temporary = "";
      const url = await getCardImageUrlAsync(c, false, (value) => {
        temporary = value;
      }).catch(() => "");
      const src = await raster(url, signal).finally(() => {
        if (temporary) URL.revokeObjectURL(temporary);
      });
      if (src) {
        const img = doc.createElement("img");
        img.src = src;
        img.alt = c.name;
        box.style.padding = "0";
        box.append(img);
        continue;
      }
    }
    const content = cardBody(doc, c);
    box.append(element(doc, "h2", c.name), content);
    if (box.scrollHeight > box.clientHeight + 1) {
      const number = "第 " + (i + 1) + " 张";
      const full = element(doc, "div");
      full.append(element(doc, "strong", c.name), content);
      extra.push([number, full]);
      box.replaceChildren(
        element(doc, "h2", number + " · 见补充页"),
        element(
          doc,
          "div",
          Array.from((c.name + "\n" + content.textContent).replace(/\s+/g, " "))
            .slice(0, 50)
            .join("") + "…",
        ),
      );
    }
  }
  if (extra.length) flow(doc, key, extra, true);
}

async function template(
  doc: Document,
  s: SheetData,
  key: Group,
  signal: AbortSignal,
) {
  const id = resolveProfessionThemeId(s.cards[0]);
  const front = key === "front",
    companion = key === "rangerCompanion";
  const overflow = new Map<string, PrintOverflow>();
  const report = (entry: PrintOverflow | undefined, name: string) => {
    if (entry) overflow.set(name, entry);
    else overflow.delete(name);
  };
  let node: ReactNode;
  if (companion) {
    node = <ReferenceCompanionSheet sheet={s} onOverflow={report} />;
  } else if (id) {
    const card = s.cards[0];
    node = (
      <ReferenceSheet
        sheet={s}
        id={id}
        page={front ? 1 : 2}
        customRules={card.description !== presets[id].description}
        customHope={
          card.professionSpecial?.希望特性 !== presets[id].hopeFeature
        }
        onOverflow={report}
      />
    );
  } else {
    flow(
      doc,
      key,
      front ? genericFront(s) : genericBack(s),
      false,
      front ? "" : s.characterImage,
    );
    return;
  }
  const page = paper(doc, key);
  const root = createRoot(page);
  let mounted = true;
  try {
    // Layout effects run against the isolated document with the font already loaded.
    flushSync(() => root.render(node));
    const result = page.firstElementChild?.cloneNode(true);
    if (!result) throw new Error("模板渲染失败");
    const fields = Array.from(
      overflow.values(),
      (x) => [x.label, x.text] as Block,
    );
    root.unmount();
    mounted = false;
    page.append(result);
    const bg = page.querySelector<HTMLImageElement>(".reference-background")!;
    const src = await raster(bg.src, signal);
    if (!src) {
      page.remove();
      if (companion) throw new Error("无法加载伙伴模板，请重试");
      flow(
        doc,
        key,
        front ? genericFront(s) : genericBack(s),
        false,
        front ? "" : s.characterImage,
      );
      return;
    }
    bg.src = src;
    if (fields.length) flow(doc, key, fields, true);
  } finally {
    if (mounted) root.unmount();
  }
}

export async function renderDocument(
  doc: Document,
  source: SheetData,
  selected: Group[],
  text: boolean,
  signal: AbortSignal,
) {
  const s = printValues(source);
  doc.title = (s.name || "角色卡") + " · Daggerheart";
  doc.head.append(element(doc, "style", css));
  await Promise.all([
    doc.fonts.load('11pt "Reference Ink"'),
    document.fonts.load('11pt "Reference Ink"'),
  ]);
  await doc.fonts.ready;
  for (const key of selected) {
    signal.throwIfAborted();
    if (key === "back")
      s.characterImage = await raster(s.characterImage, signal);
    if (key === "rangerCompanion")
      s.companionImage = await raster(s.companionImage, signal);
    if (key === "front" || key === "back" || key === "rangerCompanion")
      await template(doc, s, key, signal);
    else if (key === "focus" || key === "inventory")
      await cards(doc, s, key, text, signal);
    else flow(doc, key, await appendix(s, key));
  }
  await Promise.all(Array.from(doc.images, (img) => img.decode()));
  await doc.fonts.ready;
  signal.throwIfAborted();
  const pages = Array.from(doc.querySelectorAll<HTMLElement>(".paper"));
  pages.forEach((page, i) => {
    page.dataset.index = String(i);
    if (page.classList.contains("flow"))
      page.append(
        element(
          doc,
          "footer",
          groups[page.dataset.group as Group] +
            "    " +
            (i + 1) +
            " / " +
            pages.length,
        ),
      );
  });
  return pages;
}

export async function offlineCSS(signal: AbortSignal) {
  return css.replace(font, await inline(font, signal));
}
