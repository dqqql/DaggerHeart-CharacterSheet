import type { SheetData } from "@/lib/sheet-data";
import { confirmHTMLSize } from "../storage/html-size";
import { BackupCancelled, exportCardImageAttachments } from "../storage/card-image-backup";
import { portableSheet } from "../storage/portable";
import { offlineCSS } from "./document";

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function standaloneHTML(sheet: SheetData, css: string, body: string) {
  // Keep the legacy marker inside an inert block. The importer reads JSON only.
  const json = JSON.stringify(portableSheet(sheet)).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=810"><title>Daggerheart · 角色卡</title>
<meta data-exporter="daggerheart-character-sheet" name="generator" content="https://dhsheet.top">
<script type="text/plain" id="character-data">window.characterData = ${json};</script>
<style>${css}</style></head><body>${body}</body></html>`;
}

export async function saveHTML(
  sheet: SheetData,
  doc: Document,
  signal: AbortSignal,
) {
  const data = await exportCardImageAttachments(portableSheet(sheet));
  const html = standaloneHTML(
    data,
    await offlineCSS(signal),
    doc.body.innerHTML,
  );
  signal.throwIfAborted();
  const file = new Blob([html], { type: "text/html;charset=utf-8" });
  if (!confirmHTMLSize(file.size)) throw new BackupCancelled("已取消导出");
  download(file, (sheet.name || "角色卡") + ".html");
}

export function preferFile() {
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 0 &&
      (matchMedia("(pointer:coarse)").matches || innerWidth < 1024))
  );
}

export async function savePDF(
  pages: HTMLElement[],
  name: string,
  signal: AbortSignal,
  progress: (page: number) => void,
) {
  const { default: capture } = await import("html2canvas-pro");
  const pdf = new (await import("jspdf")).jsPDF({ format: "a4", unit: "mm", compress: true });
  for (const [i, page] of pages.entries()) {
    signal.throwIfAborted();
    progress(i + 1);
    const index = page.dataset.index!;
    const canvas = await capture(page, {
      scale: 2,
      logging: false,
      backgroundColor: "#fff",
      windowWidth: 820,
      windowHeight: 1140,
      onclone: async (doc) => {
        for (const other of doc.querySelectorAll(".paper"))
          if (other.getAttribute("data-index") !== index) other.remove();
        await doc.fonts.ready;
      },
    });
    try {
      signal.throwIfAborted();
      if (i) pdf.addPage();
      pdf.addImage(canvas, "PNG", 0, 0, 210, 297);
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
  signal.throwIfAborted();
  download(pdf.output("blob"), name + ".pdf");
}
