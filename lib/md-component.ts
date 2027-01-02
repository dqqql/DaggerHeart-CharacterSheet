export interface MarkdownRenderSection {
    content: string;
    isCentered: boolean;
}

const CENTER_BLOCK_PATTERN = /\[center\]([\s\S]*?)\[\/center\]/gi;

const CJK_EMPHASIS_PATTERN = /(?<!\*)(\*{1,3})(?!\s)([^*\n]+?)(?<!\s)\1(?!\*)/g;
const PUNCT_OR_SYMBOL_START = /^[\p{P}\p{S}]/u;
const PUNCT_OR_SYMBOL_END = /[\p{P}\p{S}]$/u;
const WORD_CHAR = /^[^\s\p{P}\p{S}]/u;

/**
 * CommonMark rejects closing `*`/`**`/`***` preceded by punctuation (e.g. `：`, `）`)
 * when immediately followed by a non-whitespace, non-punctuation character (e.g. CJK).
 * Insert a single space at those boundaries so `**追猎：**花费` and `*无畏：*若在攻击`
 * render consistently with PbDH and 匕首港's SafeMarkdown.
 */
export function normalizeCjkBold(text: string): string {
    if (!text || !text.includes("*")) {
        return text;
    }

    return text.replace(CJK_EMPHASIS_PATTERN, (match, stars: string, inner: string, offset: number, source: string) => {
        const prev = offset > 0 ? source[offset - 1] : "";
        const next = source[offset + match.length] ?? "";
        const needLeadingSpace =
            !!prev && WORD_CHAR.test(prev) && PUNCT_OR_SYMBOL_START.test(inner);
        const needTrailingSpace =
            !!next && WORD_CHAR.test(next) && PUNCT_OR_SYMBOL_END.test(inner);
        if (!needLeadingSpace && !needTrailingSpace) {
            return match;
        }
        return `${needLeadingSpace ? " " : ""}${stars}${inner}${stars}${needTrailingSpace ? " " : ""}`;
    });
}

function transformInlineCustomSyntax(text: string): string {
    return normalizeCjkBold(text)
        // 罗德岛卡库以独占段落开头的反斜杠表示规则补充或释义。
        // 转为 Markdown 引用块，让所有卡牌视图都以注释样式呈现，而非显示原始标记。
        .replace(/(^|\r?\n\s*\r?\n)[\t ]*\\(?!~)(?=\S)/g, "$1> ")
        // 卡库中的 `\\~` 是名称与说明之间的旧分隔符。
        .replace(/\\~/g, "：")
        .replace(/\[(input|box):(\d+)\]/g, (_, type: string, value: string) => `\`card-${type}:${value}\``)
        .replace(/\[(checkbox):(\d+)\]/g, (_, type: string, value: string) => `\`card-${type}:${value}\``)
        .replace(/\[(checkbox)\]/g, (_, type: string) => `\`card-${type}\``);
}

export function transformCustomSyntax(text: string): string {
    return transformInlineCustomSyntax(text);
}

export function splitMarkdownRenderSections(text: string): MarkdownRenderSection[] {
    const sections: MarkdownRenderSection[] = [];
    let lastIndex = 0;

    for (const match of text.matchAll(CENTER_BLOCK_PATTERN)) {
        const matchIndex = match.index ?? 0;

        if (matchIndex > lastIndex) {
            sections.push({
                content: transformInlineCustomSyntax(text.slice(lastIndex, matchIndex)),
                isCentered: false,
            });
        }

        sections.push({
            content: transformInlineCustomSyntax(match[1] ?? ""),
            isCentered: true,
        });

        lastIndex = matchIndex + match[0].length;
    }

    if (lastIndex < text.length) {
        sections.push({
            content: transformInlineCustomSyntax(text.slice(lastIndex)),
            isCentered: false,
        });
    }

    if (sections.length === 0) {
        return [{ content: transformInlineCustomSyntax(text), isCentered: false }];
    }

    return sections.filter(section => section.content.length > 0);
}

export function normalizeLegacyHtmlToMarkdown(text: string): string {
    if (!text) {
        return text;
    }

    return text
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/?strong>/gi, "**")
        .replace(/<\/?em>/gi, "*");
}
