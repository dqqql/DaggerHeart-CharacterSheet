import { sheetResourceId } from "../utils/hope-fear-identity";
import type { ImportData } from "../card-types";
import type { ResourcePackageLogicalDocument as Document } from "./contract";
import type { Weapon } from "@/data/list/primary-weapon";
import type { ArmorItem } from "@/data/list/armor";
import { normalizeCjkBold } from "@/lib/md-component";

export type Equipment = {
  weapons: (Weapon & { weaponType: "primary" | "secondary"; id: string })[];
  armor: ArmorItem[];
};
export const groups = [
  "profession",
  "ancestry",
  "community",
  "subclass",
  "domain",
  "variant",
] as const;
type Fields = Record<string, unknown>;
export function str(value: unknown) {
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "";
}
function isObject(value: unknown): value is Fields {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function fields(value: unknown): Fields {
  if (!isObject(value))
    throw Error("资源字段格式错误");
  return value as Fields;
}
const CONTENT_BLOCK_KEYS = new Set(["名称", "标题", "原文", "描述", "文字", "内容"]);
const FEATURE_KEYS = new Set(["特性名称", "特性原文", "特性描述"]);
const VARIANT_META_ORDER = [
  "位阶",
  "等级",
  "归属职业",
  "主职",
  "子职业",
  "指挥属性",
  "属性",
  "唤出费用",
  "回想",
  "距离",
  "负荷",
  "伤害",
  "伤害类型",
  "护甲值",
  "重度伤害阈值",
  "严重伤害阈值",
  "同谐",
  "不谐",
  "掷骰",
];
const VARIANT_SKIP_KEYS = new Set([
  "名称",
  "类型",
  "简介",
  "原文",
  "内容",
  "特性",
  "特性名称",
  "特性原文",
  "特性描述",
]);

function formatContentBlock(data: Fields): string | null {
  const keys = Object.keys(data);
  if (keys.length === 0 || !keys.every((k) => CONTENT_BLOCK_KEYS.has(k))) return null;
  const title = str(data.名称 ?? data.标题).trim();
  const orig = str(data.原文).trim();
  const rawBody = data.描述 ?? data.文字 ?? data.内容;
  const body =
    typeof rawBody === "string" || typeof rawBody === "number"
      ? normalizeCjkBold(String(rawBody).trim())
      : rawBody != null
        ? describe(rawBody)
        : "";
  if (!title && !body) return null;
  if (title && body) {
    const heading = orig ? `**${title}**（${orig}）` : `**${title}**`;
    return `${heading}\n${body}`;
  }
  if (body) return body;
  return orig ? `**${title}**（${orig}）` : `**${title}**`;
}

function isShortMetaValue(value: unknown): boolean {
  if (typeof value === "number" || typeof value === "boolean") return true;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return !!trimmed && !trimmed.includes("\n") && trimmed.length <= 40;
  }
  if (Array.isArray(value)) {
    return (
      value.length > 0 &&
      value.every((v) => typeof v === "string" || typeof v === "number") &&
      value.map(String).join("/").length <= 40
    );
  }
  return false;
}

function formatMetaValue(value: unknown): string {
  if (Array.isArray(value)) return value.map(str).filter(Boolean).join("/");
  return str(value).trim();
}

function makeBrief(items: Array<string | undefined>): Record<string, string> | undefined {
  const clean = items.map((v) => (v ?? "").trim()).filter(Boolean).slice(0, 3);
  if (clean.length === 0) return undefined;
  return Object.fromEntries(clean.map((value, index) => [`item${index + 1}`, value]));
}

function tierTag(value: unknown): string | undefined {
  const raw = str(value).trim();
  if (!raw) return undefined;
  return /^[0-9]{1,3}$/.test(raw) ? `T${raw}` : raw;
}

function numericLevel(value: unknown): number | undefined {
  const raw = str(value).trim();
  return /^[0-9]{1,3}$/.test(raw) ? Number(raw) : undefined;
}

function formatInlineFeature(name: unknown, desc: unknown, fallbackLabel = "特性"): string | undefined {
  const n = str(name).trim();
  const body = normalizeCjkBold(str(desc).trim());
  if (n && body) return `***${n}：*** ${body}`;
  if (body) return fallbackLabel ? `***${fallbackLabel}：*** ${body}` : body;
  if (n) return `***${n}***`;
  return undefined;
}

function formatInlineContentItems(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  const lines: string[] = [];
  for (const item of content) {
    if (!isObject(item)) {
      const text = describe(item);
      if (text) lines.push(text);
      continue;
    }
    const title = str(item.名称 ?? item.标题).trim();
    const rawBody = item.描述 ?? item.文字 ?? item.内容;
    const body =
      typeof rawBody === "string" || typeof rawBody === "number"
        ? normalizeCjkBold(String(rawBody).trim())
        : rawBody != null
          ? describe(rawBody)
          : "";
    if (title && body) lines.push(`***${title}：*** ${body}`);
    else if (body) lines.push(body);
    else if (title) lines.push(`***${title}***`);
  }
  return lines;
}

function formatBuiltInVariant(
  supportedTemplate: string | undefined,
  templateId: string,
  kind: string,
  d: Fields,
): { effect: string; brief?: Record<string, string>; level?: number } | null {
  if (supportedTemplate === "护甲") {
    const lines: string[] = [
      `***护甲值：*** ${str(d.护甲值).trim()}`,
      `***伤害阈值：*** ${str(d.重度伤害阈值).trim()} / ${str(d.严重伤害阈值).trim()}`,
    ];
    const feat = formatInlineFeature(d.特性名称, d.特性描述);
    if (feat) lines.push(feat);
    return {
      effect: lines.join("\n\n"),
      brief: makeBrief([tierTag(d.位阶)]),
      level: numericLevel(d.位阶),
    };
  }

  if (supportedTemplate === "武器") {
    const attackSummary = [d.距离, d.属性, d.伤害, d.伤害类型]
      .map((v) => str(v).trim())
      .filter(Boolean)
      .join(" ");
    const lines: string[] = [];
    if (attackSummary) lines.push(`***攻击掷骰：*** ${attackSummary}`);
    const feat = formatInlineFeature(d.特性名称, d.特性描述);
    if (feat) lines.push(feat);
    return {
      effect: lines.join("\n\n"),
      brief: makeBrief([tierTag(d.位阶), str(d.负荷), str(d.属性)]),
      level: numericLevel(d.位阶),
    };
  }

  if (templateId === "物品") {
    const lines: string[] = [];
    const intro = str(d.简介).trim();
    if (intro) lines.push(intro);
    const feat = formatInlineFeature(d.特性名称, d.特性描述, "");
    if (feat) lines.push(feat);
    const roll = str(d.掷骰).trim();
    return {
      effect: lines.join("\n\n"),
      brief: makeBrief([roll ? `掷骰 ${roll}` : undefined]),
    };
  }

  if (templateId === "自由" && kind === "武术架势") {
    const lines = formatInlineContentItems(d.内容);
    return {
      effect: lines.join("\n\n"),
      brief: makeBrief([tierTag(d.位阶), str(d.职业), str(d.子职业)]),
      level: numericLevel(d.位阶),
    };
  }

  if (templateId === "自由" && kind === "转变卡") {
    const lines: string[] = [];
    const intro = str(d.简介).trim();
    if (intro) lines.push(intro);
    lines.push(...formatInlineContentItems(d.内容));
    return {
      effect: lines.join("\n\n"),
      brief: makeBrief([tierTag(d.位阶)]),
      level: numericLevel(d.位阶),
    };
  }

  return null;
}

function formatVariantData(raw: unknown): {
  effect: string;
  brief?: Record<string, string>;
  level?: number;
} {
  if (!isObject(raw)) {
    return { effect: describe(raw) };
  }

  const subtitleParts: string[] = [];
  const intro = str(raw.简介).trim();
  const orig = str(raw.原文).trim();
  if (intro) subtitleParts.push(intro);
  if (orig) subtitleParts.push(orig);

  const metaEntries: Array<[string, string]> = [];
  const extraBodySections: string[] = [];

  const remainingKeys = Object.keys(raw).filter((k) => !VARIANT_SKIP_KEYS.has(k));
  const orderedKeys = [
    ...VARIANT_META_ORDER.filter((k) => remainingKeys.includes(k)),
    ...remainingKeys.filter((k) => !VARIANT_META_ORDER.includes(k)),
  ];

  for (const key of orderedKeys) {
    const value = raw[key];
    if (value === "" || value == null) continue;
    if (isShortMetaValue(value)) {
      const formatted = formatMetaValue(value);
      if (formatted) metaEntries.push([key, formatted]);
    } else {
      const body = describe(value);
      if (body) extraBodySections.push(`**${key}**\n${body}`);
    }
  }

  const headerSections: string[] = [];
  if (subtitleParts.length > 0) {
    headerSections.push(subtitleParts.join(" · "));
  }
  if (metaEntries.length > 0) {
    headerSections.push(
      metaEntries.map(([k, v]) => `**${k}**：${v}`).join("\n"),
    );
  }

  const bodySections: string[] = [];
  if (raw.内容 != null && raw.内容 !== "") {
    const contentText = describe(raw.内容);
    if (contentText) bodySections.push(contentText);
  }
  if (raw.特性 != null && raw.特性 !== "") {
    const traitText = describe(raw.特性);
    if (traitText) bodySections.push(traitText);
  }
  const featureName = str(raw.特性名称).trim();
  const featureDesc = normalizeCjkBold(str(raw.特性描述).trim());
  const featureOrig = str(raw.特性原文).trim();
  if (featureName && featureDesc) {
    const heading = featureOrig ? `**${featureName}**（${featureOrig}）` : `**${featureName}**`;
    bodySections.push(`${heading}\n${featureDesc}`);
  } else if (featureDesc) {
    bodySections.push(featureDesc);
  } else if (featureName) {
    bodySections.push(featureOrig ? `**${featureName}**（${featureOrig}）` : `**${featureName}**`);
  }
  bodySections.push(...extraBodySections);

  const parts: string[] = [];
  if (headerSections.length > 0) parts.push(headerSections.join("\n\n"));
  if (bodySections.length > 0) parts.push(bodySections.join("\n\n"));

  const briefItems = metaEntries.slice(0, 3).map(([k, v]) => `${k}：${v}`);
  const brief =
    briefItems.length > 0
      ? Object.fromEntries(briefItems.map((value, index) => [`item${index + 1}`, value]))
      : undefined;

  return { effect: parts.join("\n\n"), brief };
}

export function describe(value: unknown): string {
  if (Array.isArray(value)) return value.map(describe).filter(Boolean).join("\n\n");
  if (typeof value === "boolean" || value === null) return String(value);
  if (typeof value !== "object") return normalizeCjkBold(str(value));
  const data = fields(value);
  if (data.特性名称 && Object.keys(data).every((k) => FEATURE_KEYS.has(k)))
    return "**" + str(data.特性名称) + "** " + normalizeCjkBold(str(data.特性描述));
  const block = formatContentBlock(data);
  if (block !== null) return block;
  return Object.entries(data)
    .filter(([, v]) => v !== "" && v != null)
    .map(([k, v]) => k + "：" + describe(v))
    .join("\n");
}
// These seven PbDH templates share the same fields across these revisions.
// The envelope contract allows arbitrary JSON, even for familiar template IDs.
function supportsTemplate(template: Document["resources"][number]["template"], d: Fields) {
  if (!["1.0.0", "1.0.1", "1.1.0"].includes(template.version) || !str(d.名称).trim()) return false;
  const numeric = (v: unknown) => /^[0-9]{1,3}$/.test(str(v));
  const feature = (v: unknown) => isObject(v) && typeof v.特性描述 === "string";
  switch (template.id) {
    case "职业":
      return numeric(d.生命点) && Number(d.生命点) > 0 && numeric(d.闪避值)
        && Array.isArray(d.领域) && d.领域.length >= 2 && d.领域.every(v => str(v).trim());
    case "子职业":
      return !!str(d.主职).trim() && ["基础", "进阶", "精通", "基石", "专精", "大师"].includes(str(d.等级));
    case "种族":
      return Array.isArray(d.特性) && d.特性.length > 0 && d.特性.every(feature);
    case "社群":
      return feature(d.特性);
    case "领域卡":
      return !!str(d.领域).trim() && numeric(d.等级) && Number(d.等级) >= 1 && Number(d.等级) <= 10 && numeric(d.回想);
    case "武器":
      return numeric(d.位阶) && ["主武器", "副武器"].includes(str(d.类型)) && !!str(d.伤害);
    case "护甲":
      return [d.位阶, d.护甲值, d.重度伤害阈值, d.严重伤害阈值].every(numeric);
    default:
      return false;
  }
}

export function convert(doc: Pick<Document, "package" | "resources">, media: Map<string, Uint8Array>) {
  const rows: Record<string, Fields[]> = {
    profession: [],
    ancestry: [],
    community: [],
    subclass: [],
    domain: [],
    variant: [],
  };
  const images = new Map<string, Blob>();
  const equipment: Equipment = { weapons: [], armor: [] };
  for (const r of doc.resources) {
    const d: Fields = isObject(r.data) ? r.data : {};
    const name =
      str(d.名称) ||
      r.path
        .split("/")
        .pop()!
        .replace(/\.json$/, "");
    const intro = str(d.简介).trim() || "—";
    const asset = r.media.卡图 ?? r.media.图片 ?? Object.values(r.media)[0];
    // Resource IDs are unique only inside their package. Keep split features
    // separate from ordinary IDs such as "resource-1-1".
    function resourceId(group: string, ordinal?: number) {
      const raw = ordinal ? r.id + "-" + ordinal : r.id;
      const local = sheetResourceId(doc.package.id, group, raw);
      if (local !== raw) return local;
      return "pb:" + doc.package.id + ":" + (ordinal ?? 0) + ":" + r.id;
    }
    function add(group: (typeof groups)[number], extra: Fields, ordinal?: number) {
      const id = resourceId(group, ordinal);
      if (asset)
        images.set(
          id,
          new Blob([media.get(asset)!.slice().buffer], { type: "image/webp" }),
        );
      rows[group].push({ id, 名称: name, ...extra });
    }
    const template = supportsTemplate(r.template, d) ? r.template.id : undefined;
    switch (template) {
      case "职业": {
        const domains = Array.isArray(d.领域) ? d.领域 : [];
        add("profession", {
          简介: intro,
          领域1: str(domains[0]),
          领域2: str(domains[1]),
          起始生命: Number(d.生命点),
          起始闪避: Number(d.闪避值),
          起始物品: str(d.职业物品) || "—",
          希望特性: describe(d.希望特性) || "—",
          职业特性: describe(d.特性) || "—",
        });
        break;
      }
      case "子职业": {
        const level =
          d.等级 === "基础"
            ? "基石"
            : d.等级 === "进阶"
              ? "专精"
              : d.等级 === "精通"
                ? "大师"
                : str(d.等级);
        add("subclass", {
          名称: name + level,
          子职业: name,
          主职: str(d.主职),
          等级: level,
          施法: str(d.施法属性).trim() || "不可施法",
          描述: describe(d.特性) || intro,
        });
        break;
      }
      case "种族":
        (d.特性 as Fields[]).forEach((f, i) =>
          add(
            "ancestry",
            {
              名称: str(f.特性名称) || name,
              种族: name,
              简介: intro,
              效果: str(f.特性描述) || str(f.特性名称) || intro,
              类别: i + 1,
            },
            i + 1,
          ),
        );
        break;
      case "社群":
        add("community", {
          简介: intro,
          特性: str(fields(d.特性).特性名称) || name,
          描述: str(fields(d.特性).特性描述) || intro,
        });
        break;
      case "领域卡":
        add("domain", {
          领域: str(d.领域),
          属性: str(d.属性) || "—",
          等级: Number(d.等级),
          回想: Number(d.回想),
          描述: str(d.特性描述) || intro,
        });
        break;
      default: {
        const kind = str(d.类型).trim() || r.template.id;
        const common = {
          名称: name,
          等级: "T" + str(d.位阶),
          特性名称: str(d.特性名称),
          描述: str(d.特性描述),
        };
        if (template === "武器")
          equipment.weapons.push({
            ...common,
            id: resourceId("variant"),
            weaponType: kind === "副武器" ? "secondary" : "primary",
            属性: str(d.属性),
            伤害类型: str(d.伤害类型),
            范围: str(d.距离),
            伤害: str(d.伤害),
            负荷: str(d.负荷),
          } as Equipment["weapons"][number]);
        if (template === "护甲")
          equipment.armor.push({
            ...common,
            伤害阈值: str(d.重度伤害阈值) + "/" + str(d.严重伤害阈值),
            护甲值: Number(d.护甲值),
          } as ArmorItem);
        const formatted =
          formatBuiltInVariant(template, r.template.id, kind, d) ??
          formatVariantData(r.data);
        add("variant", {
          类型: kind,
          子类别: r.template.id,
          效果: formatted.effect || name,
          ...(formatted.level !== undefined ? { 等级: formatted.level } : {}),
          ...(formatted.brief ? { 简略信息: formatted.brief } : {}),
        });
      }
    }
  }
  const names = (group: string, key: string) => [
    ...new Set(rows[group].map((row) => str(row[key])).filter(Boolean)),
  ];
  const data = {
    ...rows,
    ...doc.package,
    packageId: doc.package.id,
    customFieldDefinitions: {
      professions: names("profession", "名称"),
      ancestries: names("ancestry", "种族"),
      communities: names("community", "名称"),
      domains: [
        ...new Set([
          ...names("domain", "领域"),
          ...names("profession", "领域1"),
          ...names("profession", "领域2"),
        ]),
      ],
      variants: names("variant", "类型"),
    },
  } as ImportData;
  return { data, images, equipment };
}
