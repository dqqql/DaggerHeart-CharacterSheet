import type { ImportData } from "../card-types";
import type { ResourcePackageLogicalDocument as Document } from "./contract";
import type { Weapon } from "@/data/list/primary-weapon";
import type { ArmorItem } from "@/data/list/armor";
import { readFile, verify } from "./archive";
import { HOPE_PACKAGE, HOPE_PUBLICATION, download } from "./download";

export type Equipment = {
  weapons: (Weapon & { weaponType: "primary" | "secondary"; id: string })[];
  armor: ArmorItem[];
};
const groups = [
  "profession",
  "ancestry",
  "community",
  "subclass",
  "domain",
  "variant",
] as const;
type Fields = Record<string, unknown>;
function str(value: unknown) {
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "";
}
function fields(value: unknown): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("资源字段格式错误");
  return value as Fields;
}
function describe(value: unknown): string {
  if (Array.isArray(value)) return value.map(describe).join("\n\n");
  if (!value || typeof value !== "object") return str(value);
  const data = fields(value);
  if (data.特性名称)
    return "**" + str(data.特性名称) + "** " + str(data.特性描述);
  return Object.entries(data)
    .filter(([, v]) => v)
    .map(([k, v]) => k + "：" + describe(v))
    .join("\n");
}
function number(value: unknown) {
  const n = Number(str(value));
  if (!Number.isInteger(n) || n < 0 || n > 999) throw Error("卡牌数值无效");
  return n;
}

function convert(doc: Document, media: Map<string, Uint8Array>) {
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
    const d = fields(r.data);
    const name =
      str(d.名称) ||
      r.path
        .split("/")
        .pop()!
        .replace(/\.json$/, "");
    const intro = str(d.简介);
    const asset = r.media.卡图 ?? r.media.图片 ?? Object.values(r.media)[0];
    function add(group: (typeof groups)[number], extra: Fields, id = r.id) {
      if (asset)
        images.set(
          id,
          new Blob([media.get(asset)!.slice().buffer], { type: "image/webp" }),
        );
      rows[group].push({ id, 名称: name, ...extra });
    }
    switch (r.template.id) {
      case "职业": {
        const domains = Array.isArray(d.领域) ? d.领域 : [];
        add("profession", {
          简介: intro,
          领域1: str(domains[0]),
          领域2: str(domains[1]),
          起始生命: number(d.生命点),
          起始闪避: number(d.闪避值),
          起始物品: str(d.职业物品),
          希望特性: describe(d.希望特性),
          职业特性: describe(d.特性),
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
          施法: str(d.施法属性) || "不可施法",
          描述: describe(d.特性),
        });
        break;
      }
      case "种族":
        if (!Array.isArray(d.特性) || !d.特性.length)
          throw Error(name + " 缺少种族特性");
        d.特性.forEach((f, i) =>
          add(
            "ancestry",
            {
              名称: str(fields(f).特性名称) || name,
              种族: name,
              简介: intro,
              效果: str(f.特性描述),
              类别: i + 1,
            },
            r.id + "-" + (i + 1),
          ),
        );
        break;
      case "社群":
        add("community", {
          简介: intro,
          特性: str(fields(d.特性).特性名称),
          描述: str(fields(d.特性).特性描述),
        });
        break;
      case "领域卡":
        add("domain", {
          领域: str(d.领域),
          属性: str(d.属性),
          等级: number(d.等级),
          回想: number(d.回想),
          描述: str(d.特性描述),
        });
        break;
      default: {
        const kind = str(d.类型) || r.template.id;
        const common = {
          名称: name,
          等级: "T" + str(d.位阶),
          特性名称: str(d.特性名称),
          描述: str(d.特性描述),
        };
        if (r.template.id === "武器")
          equipment.weapons.push({
            ...common,
            id: r.id,
            weaponType: kind === "副武器" ? "secondary" : "primary",
            属性: str(d.属性),
            伤害类型: str(d.伤害类型),
            范围: str(d.距离),
            伤害: str(d.伤害),
            负荷: str(d.负荷),
          } as Equipment["weapons"][number]);
        if (r.template.id === "护甲")
          equipment.armor.push({
            ...common,
            伤害阈值: str(d.重度伤害阈值) + "/" + str(d.严重伤害阈值),
            护甲值: number(d.护甲值),
          } as ArmorItem);
        add("variant", {
          类型: kind,
          子类别: r.template.id,
          效果: describe(d) || name,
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

export async function readPackage(file: File) {
  const { doc, media } = await readFile(file);
  if (doc?.contractVersion || /\.pbres$/i.test(file.name))
    return convert(await verify(doc, media), media);
  if (
    !doc ||
    typeof doc.name !== "string" ||
    !doc.name.trim() ||
    doc.cards ||
    !groups.some((k) => doc[k]?.length)
  )
    throw Error("请选择 PbDH 资源包或分组卡牌 JSON");
  for (const key of ["author", "version", "description", "packageId"]) {
    if (doc[key] !== undefined && typeof doc[key] !== "string")
      throw Error("卡包元数据无效");
  }
  if (doc.dependencies?.length)
    throw Error("请先在 PbDH 工坊将依赖资源打包为独立资源包");
  if (doc.customFieldDefinitions) {
    for (const value of Object.values(fields(doc.customFieldDefinitions))) {
      if (!Array.isArray(value) || value.some((v) => typeof v !== "string"))
        throw Error("自定义字段须为名称列表");
    }
  }
  for (const group of groups) {
    if (doc[group] !== undefined && !Array.isArray(doc[group]))
      throw Error("卡牌分组格式无效");
    for (const row of doc[group] ?? []) {
      for (const [key, value] of Object.entries(fields(row))) {
        if (
          key === "简略信息" &&
          Object.values(fields(value)).every((v) => typeof v === "string")
        )
          continue;
        if (value !== null && typeof value === "object")
          throw Error("卡牌字段格式不正确：" + key);
      }
      if (
        typeof row.id !== "string" ||
        !row.id.trim() ||
        typeof row.名称 !== "string" ||
        !row.名称.trim() ||
        row.imageUrl ||
        row.hasLocalImage
      )
        throw Error("JSON 需要有效的卡牌 ID 和名称，带图请使用 .pbres");
    }
  }
  doc.packageId = "json:" + (str(doc.packageId) || doc.name.trim());
  return {
    data: doc as ImportData,
    images: new Map<string, Blob>(),
    equipment: undefined,
  };
}

export async function fetchPackage(id: string, timeout?: number) {
  const pack = await readPackage(await download(id, timeout));
  if ((id === HOPE_PUBLICATION) !== (pack.data.packageId === HOPE_PACKAGE))
    throw Error("预装包身份不匹配");
  return pack;
}
