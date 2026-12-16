import type { SheetData } from "@/lib/sheet-data";
import { exportCardImageAttachments } from "../storage/card-image-backup";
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
  download(
    new Blob([html], { type: "text/html;charset=utf-8" }),
    (sheet.name || "角色卡") + ".html",
  );
}

export function preferFile() {
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 0 &&
      (matchMedia("(pointer:coarse)").matches || innerWidth < 1024))
  );
}

export async function saveImages(
  pages: HTMLElement[],
  name: string,
  mode: "pdf" | "mono" | "jpg",
  signal: AbortSignal,
  progress: (page: number) => void,
) {
  const { default: capture } = await import("html2canvas-pro");
  const pdf =
    mode === "jpg"
      ? null
      : new (await import("jspdf")).jsPDF({
          format: "a4",
          unit: "mm",
          compress: true,
        });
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
      if (mode === "mono") {
        const ctx = canvas.getContext("2d")!;
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const p = pixels.data;
        for (let j = 0; j < p.length; j += 4)
          p[j] =
            p[j + 1] =
            p[j + 2] =
              0.299 * p[j] + 0.587 * p[j + 1] + 0.114 * p[j + 2];
        ctx.putImageData(pixels, 0, 0);
      }
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) =>
            b?.type === "image/jpeg"
              ? resolve(b)
              : reject(new Error("无法生成 JPG")),
          "image/jpeg",
          0.94,
        ),
      );
      signal.throwIfAborted();
      if (pdf) {
        if (i) pdf.addPage();
        pdf.addImage(
          new Uint8Array(await blob.arrayBuffer()),
          "JPEG",
          0,
          0,
          210,
          297,
        );
      } else
        download(
          blob,
          `${name}-${String(Number(index) + 1).padStart(2, "0")}.jpg`,
        );
    } finally {
      canvas.width = canvas.height = 0;
    }
  }
  signal.throwIfAborted();
  if (pdf)
    download(
      pdf.output("blob"),
      name + (mode === "mono" ? "-黑白" : "") + ".pdf",
    );
}
