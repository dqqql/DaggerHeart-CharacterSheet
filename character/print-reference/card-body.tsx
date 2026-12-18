import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { ExtendedStandardCard } from "@/card/card-types";
import { getCardDisplay } from "@/lib/card-display";
import { CardMarkdown } from "@/components/ui/card-markdown";
import {
  normalizeLegacyHtmlToMarkdown,
  splitMarkdownRenderSections,
} from "@/lib/md-component";

function metadata(card: ExtendedStandardCard) {
  const { typeLabel, level, recallCost, tags } = getCardDisplay(card);
  return [
    ...new Set(
      [
        typeLabel,
        card.class,
        ...tags,
        level != null ? "等级 " + level : "",
        recallCost != null ? "回想费用 " + recallCost : "",
      ]
        .map((value) => value?.trim())
        .filter(Boolean),
    ),
  ].join(" · ");
}

// Keep a detached, static copy for offline output and layout measurements.
export function cardBody(doc: Document, card: ExtendedStandardCard) {
  const host = doc.createElement("div");
  const root = createRoot(host);
  const text = [card.description, card.professionSpecial?.希望特性]
    .filter(Boolean)
    .join("\n\n");
  try {
    flushSync(() =>
      root.render(
        <div className="card-body">
          <div className="card-meta">{metadata(card)}</div>
          {splitMarkdownRenderSections(normalizeLegacyHtmlToMarkdown(text)).map(
            ({ content, isCentered }, i) => (
              <CardMarkdown
                key={i}
                className={isCentered ? "centered" : ""}
                customComponents={{
                  img: ({ alt }) => <>{alt}</>,
                  a: ({ children }) => <>{children}</>,
                  em: ({ children }) => <em>{children}</em>,
                  code: ({ children }) => {
                    const syntax =
                      /^card-(input|box|checkbox)(?::(\d+))?$/.exec(
                        String(children),
                      );
                    if (!syntax) return <code>{children}</code>;
                    const count = Math.min(100, Number(syntax[2]) || 1);
                    return syntax[1] === "input"
                      ? "_".repeat(count)
                      : "□".repeat(syntax[1] === "box" ? 1 : count);
                  },
                }}
              >
                {content}
              </CardMarkdown>
            ),
          )}
          {card.hint && <div className="card-hint">{card.hint}</div>}
        </div>,
      ),
    );
    return host.firstElementChild!.cloneNode(true) as HTMLElement;
  } finally {
    root.unmount();
  }
}

// Cut the rendered tree, never the Markdown source. Range preserves open
// formatting elements across page breaks, even inside a long paragraph.
export function prefixRange(body: HTMLElement, length: number) {
  const doc = body.ownerDocument;
  const range = doc.createRange();
  range.selectNodeContents(body);
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? "";
    if (length <= text.length) {
      range.setEnd(node, length);
      break;
    }
    length -= text.length;
  }
  return range;
}
