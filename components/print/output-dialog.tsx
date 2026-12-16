"use client";

import { useEffect, useRef, useState } from "react";
import type { SheetData } from "@/lib/sheet-data";
import {
  defaults,
  deck,
  groups,
  keys,
  type Format,
  type Group,
} from "@/character/print-reference/pages";
import { renderDocument } from "@/character/print-reference/document";
import {
  preferFile,
  saveHTML,
  saveImages,
} from "@/character/print-reference/files";
import { exportCharacterData } from "@/lib/storage";
import "./output-dialog.css";

export interface OutputRequest {
  sheet: SheetData;
  format: Format;
  text: boolean;
}

export default function OutputDialog({
  request,
  close,
}: {
  request: OutputRequest;
  close: () => void;
}) {
  const { sheet, format } = request;
  const dialog = useRef<HTMLDialogElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const quick = useRef(format);
  const [selected, setSelected] = useState(() => defaults(sheet));
  const [text, setText] = useState(request.text);
  const [pages, setPages] = useState<HTMLElement[]>([]);
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [fallback, setFallback] = useState<"pdf" | "mono" | null>(null);
  const controller = useRef<AbortController | null>(null);
  const busy = !!status;

  useEffect(() => {
    const el = dialog.current!;
    const trigger = document.querySelector<HTMLElement>(
      '[data-testid="export-menu-trigger"]',
    );
    el.showModal();
    return () => {
      el.close();
      trigger?.focus({ preventScroll: true });
    };
  }, []);

  function print(doc: Document, mono: boolean) {
    doc.body.classList.toggle("sheet-print-mono", mono);
    doc.defaultView!.addEventListener(
      "afterprint",
      () => {
        doc.body.classList.remove("sheet-print-mono");
        if (format !== "preview") close();
      },
      { once: true, signal: controller.current!.signal },
    );
    doc.defaultView!.print();
  }
  async function output(
    kind: Format,
    list: HTMLElement[],
    signal: AbortSignal,
  ) {
    const doc = list[0].ownerDocument;
    setError("");
    setFallback(null);
    try {
      if (kind === "html") {
        if (
          !window.confirm(
            "HTML 会嵌入完整角色存档，包括未勾选页面的内容。分享前请确认没有隐私信息。继续导出？",
          )
        )
          return;
        setStatus("正在打包离线 HTML…");
        await saveHTML(sheet, doc, signal);
      } else if (
        kind === "jpg" ||
        ((kind === "mono" || kind === "pdf") && preferFile())
      ) {
        setStatus("正在生成文件…");
        doc.body.classList.remove("sheet-print-mono");
        await saveImages(list, sheet.name || "角色卡", kind, signal, (i) =>
          setStatus("正在生成第 " + i + " / " + list.length + " 页"),
        );
      } else if (kind === "pdf" || kind === "mono") {
        // Some browsers return before the print dialog closes. Keep the frame alive.
        print(doc, kind === "mono");
        return;
      }
      if (!signal.aborted && format !== "preview" && kind !== "jpg") close();
    } catch (e) {
      if (signal.aborted) return;
      setError(e instanceof Error ? e.message : "导出失败，请重试");
      if (kind === "pdf" || kind === "mono") setFallback(kind);
    } finally {
      if (!signal.aborted) setStatus("");
    }
  }

  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    const { signal } = abort;
    setPages([]);
    setError("");
    setFallback(null);
    if (!selected.length) {
      setStatus("");
      return;
    }
    setStatus("正在排版…");
    const frame = document.createElement("iframe");
    frame.title = "A4 输出预览";
    const host = holder.current!;
    host.append(frame);
    const doc = frame.contentDocument!;
    doc.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      },
      { signal },
    );
    const resize = () => {
      const scale = Math.min(1, Math.max(1, host.clientWidth) / 824);
      frame.style.width = 824 + "px";
      frame.style.height = host.clientHeight / scale + "px";
      frame.style.transform = "scale(" + scale + ")";
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();
    renderDocument(doc, sheet, selected, text, signal)
      .then(async (result) => {
        if (signal.aborted) return;
        if (!result.length) throw new Error("没有可输出的页面");
        setPages(result);
        setStatus("");
        const action = quick.current;
        quick.current = "preview";
        if (action !== "preview") await output(action, result, signal);
      })
      .catch((e) => {
        if (!signal.aborted) {
          setStatus("");
          setError(e instanceof Error ? e.message : "排版失败");
        }
      });
    return () => {
      abort.abort();
      observer.disconnect();
      frame.remove();
    };
  }, [sheet, selected, text, retry]);

  const actions = [
    ["pdf", "彩色 PDF"],
    ["mono", "黑白 PDF"],
    ["html", "离线 HTML"],
    ["jpg", "逐页 JPG"],
  ] as const;
  return (
    <dialog
      ref={dialog}
      aria-label="角色卡导出"
      className="dh-output"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <aside>
        <header>
          <strong>导出角色卡</strong>
          <button onClick={close}>关闭</button>
        </header>
        <fieldset disabled={busy}>
          <legend>本次选页</legend>
          <div className="dh-options">
            {keys.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={selected.includes(k)}
                  disabled={
                    (k === "focus" || k === "inventory") &&
                    !deck(sheet, k).length
                  }
                  onChange={() =>
                    setSelected(
                      keys.filter((x) =>
                        x === k ? !selected.includes(k) : selected.includes(x),
                      ),
                    )
                  }
                />
                {groups[k]}
              </label>
            ))}
          </div>
          <label>
            卡牌样式{" "}
            <select
              value={text ? "text" : "image"}
              onChange={(e) => setText(e.target.value === "text")}
            >
              <option value="text">文字</option>
              <option value="image">图片</option>
            </select>
          </label>
        </fieldset>
        <p role="status">
          {status ||
            (pages.length ? "共 " + pages.length + " 页" : "请选择页面")}
        </p>
        {error && (
          <div role="alert">
            {error}{" "}
            <button onClick={() => setRetry((x) => x + 1)}>重新排版</button>
            {fallback && (
              <button
                onClick={() =>
                  print(pages[0].ownerDocument, fallback === "mono")
                }
              >
                改用系统打印
              </button>
            )}
          </div>
        )}
        <div className="dh-options">
          {actions.map(([k, label]) => (
            <button
              key={k}
              disabled={busy || !pages.length}
              onClick={() => output(k, pages, controller.current!.signal)}
            >
              {label}
            </button>
          ))}
        </div>
        <button onClick={() => exportCharacterData(sheet)}>
          完整角色 JSON
        </button>
        <small>
          HTML 和 JSON 包含未选页的数据。分享画面可用
          JPG。多页下载如被拦截，请允许浏览器下载多个文件。
        </small>
        {pages.length > 1 && (
          <details>
            <summary>单独下载 JPG</summary>
            {pages.map((page, i) => (
              <button
                key={i}
                disabled={busy}
                onClick={() =>
                  output("jpg", [page], controller.current!.signal)
                }
              >
                {i + 1} · {groups[page.dataset.group as Group]}
              </button>
            ))}
          </details>
        )}
      </aside>
      <div ref={holder} className="dh-output-pages" />
    </dialog>
  );
}
