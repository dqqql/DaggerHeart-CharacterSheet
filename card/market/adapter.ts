import type { ImportData } from "../card-types";
import { readFile, verify } from "./archive";
import { HOPE_PACKAGE, HOPE_PUBLICATION, download } from "./download";
import { convert, groups, fields, str, describe } from "./convert";
export { convert, type Equipment } from "./convert";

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
      // PbDH's dhsheet exporter includes the source blocks alongside 效果.
      if (group === "variant" && Array.isArray(row?.内容)) {
        if (!str(row.效果).trim()) row.效果 = describe(row.内容);
        delete row.内容;
      }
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
