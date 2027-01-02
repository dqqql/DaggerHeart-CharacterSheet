import { typedRaster } from "@/lib/raster-blob";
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
import { professionCopy } from "../appearance/profession-copy";
import { cardBody, markdownBody, prefixRange } from "./card-body";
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

.flow{padding:12mm 13mm 14mm}
h1{margin:0 0 6mm;padding-bottom:3mm;border-bottom:2px solid #365449;font:700 18pt/1.25 sans-serif;color:#365449}
h2{font:700 11pt/1.4 sans-serif;color:#365449;margin:0 0 1mm}
article{border-left:2pt solid #c3ae86;padding:1.5mm 3mm;margin-bottom:3mm;overflow-wrap:anywhere;white-space:pre-wrap}
article:last-of-type{margin-bottom:0}
article>div{min-height:5mm}
footer{position:absolute;bottom:6mm;right:13mm;color:#626865;font:9pt sans-serif}
.flow.reference-neutral{color:#292929}
.flow.reference-neutral h1,.flow.reference-neutral h2{color:#292929;border-color:#555}
.flow.reference-neutral article{border-color:#888}
.flow.reference-neutral footer{color:#666}
.card-sheet{padding:5mm}
.card-sheet h1{display:flex;align-items:center;gap:3mm;margin:0 0 3mm;padding:0;border:0;font:500 11pt/6mm sans-serif;color:#374151}
.card-sheet h1:before,.card-sheet h1:after{content:"";height:1px;background:#9ca3af;flex:1}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2mm;margin-bottom:2mm}
.card{position:relative;isolation:isolate;min-height:88mm;max-height:88mm;padding:2.2mm;border:1px solid #c8c9c6;border-radius:2mm;font:9pt/1.35 Arial,"Microsoft YaHei",sans-serif;overflow:hidden;overflow-wrap:anywhere}
.card.text-card:before{content:"";position:absolute;inset:0;z-index:-1;background:center / contain no-repeat url("/image/empty-card.webp");opacity:.065}
.card.art-card{padding:0;border:0;height:88mm}
.card.has-art{padding:0;display:flex;flex-direction:column}
.card.has-art:before{display:none}
.card.has-art .card-art{width:100%;height:30mm;flex:0 0 auto;overflow:hidden;border-bottom:1px solid #d6d7d4;background:#f4f3ef}
.card.has-art .card-art img{width:100%;height:100%;object-fit:cover;display:block}
.card.has-art .card-content{padding:1.8mm 2.2mm 2.2mm;min-height:0}
.card h2{color:#222;font-size:1.22em}
.card .card-hint{font-size:.86em;line-height:1.3;margin-top:.6em;color:#53585d;font-style:italic}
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
  const raw = await response.blob();
  const blob = url === font ? raw : await typedRaster(raw);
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
  { extra = false, portrait = "", neutral = false } = {},
) {
  const title = groups[group] + (extra ? " · 补充页" : "");
  function start() {
    const page = paper(doc, group);
    page.classList.add("flow");
    if (neutral) page.classList.add("reference-neutral");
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
  selected: Group[],
  text: boolean,
  signal: AbortSignal,
) {
  const extra: [string, HTMLElement][] = [];
  // Keep the reference sheet's slot order and share rows between both decks.
  const keys = (["focus", "inventory"] as const).filter((k) => selected.includes(k));
  const list = keys.flatMap(k => deck(s, k));
  const key = keys[0];
  if (!list.length) return;
  function newPage() {
    const page = paper(doc, key);
    page.classList.add("card-sheet");
    page.append(element(doc, "h1", "角色卡牌"));
    return page;
  }
  let page = newPage();
  let grid = element(doc, "div");
  for (const [i, c] of list.entries()) {
    signal.throwIfAborted();
    if (i % 3 === 0) {
      if (i) grid = element(doc, "div");
      grid.className = "cards";
      page.append(grid);
    }
    const box = element(doc, "div");
    box.className = "card";
    grid.append(box);
    if (page.scrollHeight > page.clientHeight + 1 || page.children.length > 4) {
      page = newPage();
      page.append(grid);
    }
    let artSrc = "";
    const isFullArtCard =
      (c.ruleset === "rhodes-island" || s.ruleSetId === "rhodes-island") &&
      c.type === "domain";
    const canUseFullArt =
      isFullArtCard &&
      !c.editedInSheet &&
      (!c.originalCard ||
        (c.originalCard.description === c.description &&
          c.originalCard.name === c.name));
    if (!text) {
      let temporary = "";
      const url = await getCardImageUrlAsync(c, false, (value) => {
        temporary = value;
      }).catch(() => "");
      artSrc = await raster(url, signal).finally(() => {
        if (temporary) URL.revokeObjectURL(temporary);
      });
      if (artSrc && canUseFullArt) {
        const img = doc.createElement("img");
        img.src = artSrc;
        img.alt = c.name;
        box.classList.add("art-card");
        box.append(img);
        continue;
      }
    }
    box.classList.add("text-card");
    const content = cardBody(doc, c);
    if (artSrc) {
      const art = element(doc, "div");
      art.className = "card-art";
      const img = doc.createElement("img");
      img.src = artSrc;
      img.alt = c.name;
      art.append(img);
      const bodyWrap = element(doc, "div");
      bodyWrap.className = "card-content";
      bodyWrap.append(element(doc, "h2", c.name), content);
      box.classList.add("has-art");
      box.append(art, bodyWrap);
    } else {
      box.append(element(doc, "h2", c.name), content);
    }
    // Compact the card first. Long rows can take more space on the same
    // sheet or move together to the next one before resorting to an appendix.
    for (const pt of [8.5, 8]) {
      if (box.scrollHeight <= box.clientHeight + 1) break;
      box.style.fontSize = pt + "pt";
    }
    if (box.clientHeight && box.scrollHeight > box.clientHeight + 1 &&
        box.scrollHeight < page.clientHeight * .91) {
      box.style.maxHeight = "none";
      if (page.scrollHeight > page.clientHeight + 1 && page.children.length > 2) {
        page = newPage();
        page.append(grid);
      }
    }
    if (box.scrollHeight > box.clientHeight + 1) {
      const number = "第 " + (i + 1) + " 张";
      const full = element(doc, "div");
      full.append(element(doc, "strong", c.name), content);
      extra.push([number, full]);
      box.classList.remove("has-art");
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
  if (extra.length) flow(doc, key, extra, { extra: true });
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
  const fallback = () => flow(
    doc,
    key,
    front
      ? genericFront(s).map(([label, value]): Block | [string, HTMLElement] =>
          label === "希望特性" || label === "职业特性"
            ? [label, markdownBody(doc, value)]
            : [label, value],
        )
      : genericBack(s),
    { portrait: front ? "" : s.characterImage, neutral: !id },
  );
  if (companion) {
    node = <ReferenceCompanionSheet sheet={s} onOverflow={report} />;
  } else {
    const card = s.cards[0];
    const copy = id ? professionCopy(card) : undefined;
    node = (
      <ReferenceSheet
        sheet={s}
        id={id}
        page={front ? 1 : 2}
        customRules={copy?.customRules}
        customHope={copy?.customHope}
        onOverflow={report}
      />
    );
  }
  const page = paper(doc, key);
  const root = createRoot(page);
  let mounted = true;
  try {
    // Layout effects run against the isolated document with the font already loaded.
    flushSync(() => root.render(node));
    const result = page.firstElementChild?.cloneNode(true) as Element | undefined;
    if (!result) throw new Error("模板渲染失败");
    result
      .querySelectorAll(".reference-field > [hidden]")
      .forEach((element) => element.remove());
    const fields = Array.from(
      overflow.values(),
      (x): Block | [string, HTMLElement] =>
        x.markdown ? [x.label, markdownBody(doc, x.text)] : [x.label, x.text],
    );
    root.unmount();
    mounted = false;
    page.append(result);
    const bg = page.querySelector<HTMLImageElement>(".reference-background")!;
    const src = await raster(bg.src, signal);
    if (!src) {
      page.remove();
      if (companion) throw new Error("无法加载伙伴模板，请重试");
      fallback();
      return;
    }
    bg.src = src;
    if (fields.length) flow(doc, key, fields, { extra: true, neutral: !id && !companion });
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
    else if (key === "focus" || key === "inventory") {
      if (key === "focus" || !selected.includes("focus"))
        await cards(doc, s, selected, text, signal);
    } else flow(doc, key, await appendix(s, key));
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
  const fallback = "/image/empty-card.webp";
  return css.replace(font, await inline(font, signal))
    .replace(fallback, await inline(fallback, signal));
}
