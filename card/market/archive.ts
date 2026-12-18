import Ajv from "ajv/dist/2020";
import { Unzip, UnzipInflate } from "fflate";
import v10 from "./1.0.0.json";
import v11 from "./1.1.0.json";
import {
  validateResourcePackageSemantics,
  type ResourcePackageLogicalDocument as Document,
} from "./contract";
import { MAX_FILE } from "./download";

const ajv = new Ajv({ strict: false });
const schemas = new Map([
  ["1.0.0", ajv.compile(v10)],
  ["1.1.0", ajv.compile(v11)],
]);
const decoder = new TextDecoder("utf-8", { fatal: true });
const MB = 1024 * 1024;

export function parseJson(bytes: Uint8Array) {
  return JSON.parse(decoder.decode(bytes), (key, value) => {
    if (["__proto__", "constructor", "prototype"].includes(key))
      throw Error("不安全的字段名");
    return value;
  });
}

function checkPath(path: string) {
  if (
    path.length > 512 ||
    /[\\:\x00-\x1f]/.test(path) ||
    path
      .replace(/\/$/, "")
      .split("/")
      .some((part) => !part || /^\.{1,2}$/.test(part))
  )
    throw Error("卡包路径不安全");
}

function unpack(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const end = bytes.length - 22;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50)
    throw Error("资源包不完整");
  const files = new Map<string, Uint8Array>();
  const seen = new Set<string>();
  let total = 0;
  const zip = new Unzip((file) => {
    checkPath(file.name);
    const key = file.name.normalize("NFC").toLowerCase();
    if (seen.has(key) || seen.size >= 4096) throw Error("重复路径或文件过多");
    seen.add(key);
    const image = /^assets\/[a-f0-9]{64}\.webp$/.test(file.name);
    const limit = image
      ? 8 * MB
      : file.name.endsWith(".json")
        ? 2 * MB
        : file.name.endsWith("/")
          ? 0
          : -1;
    if (
      limit < 0 ||
      file.originalSize === undefined ||
      file.originalSize > limit ||
      (total += file.originalSize) > 64 * MB
    )
      throw Error("包内文件类型或大小不符合要求");
    const content = new Uint8Array(file.originalSize);
    let offset = 0;
    file.ondata = (error, chunk, final) => {
      if (error) throw error;
      content.set(chunk, offset);
      offset += chunk.length;
      if (final) {
        if (offset !== content.length) throw Error("解压长度不符");
        files.set(file.name, content);
      }
    };
    file.start();
  });
  zip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 2048)
    zip.push(bytes.subarray(i, i + 2048), i + 2048 >= bytes.length);
  if (files.size !== seen.size || files.size !== view.getUint16(end + 10, true))
    throw Error("资源包目录不完整");
  const root = files.get("package.json");
  if (!root) throw Error("找不到 PbDH 资源包清单");
  files.delete("package.json");
  const doc = parseJson(root);
  if ("resources" in doc) throw Error("清单格式错误");
  doc.resources = [];
  const media = new Map<string, Uint8Array>();
  for (const [path, data] of files) {
    if (path.endsWith("/")) {
      if (
        !doc.emptyDirectories.includes(path) &&
        ![...files.keys()].some((p) => p !== path && p.startsWith(path))
      )
        throw Error("未知目录");
    } else if (path.startsWith("assets/") && path.endsWith(".webp"))
      media.set("sha256:" + path.slice(7, -5), data);
    else {
      const resource = parseJson(data);
      if ("path" in resource || path.startsWith("assets/"))
        throw Error("资源路径无效");
      doc.resources.push({ ...resource, path });
    }
  }
  return { doc, media };
}

export async function verify(doc: Document, media: Map<string, Uint8Array>) {
  if (
    !schemas.get(doc.contractVersion)?.(doc) ||
    doc.assets.length !== media.size
  )
    throw Error("资源包协议版本、字段或图片数量不符");
  for (const path of [
    ...doc.emptyDirectories,
    ...doc.resources.map((r) => r.path),
  ])
    checkPath(path);
  const paths = new Set<string>();
  for (const r of doc.resources) {
    const key = r.path.normalize("NFC").toLowerCase();
    if (paths.has(key) || !key.endsWith(".json") || key === "package.json" || key.startsWith("assets/"))
      throw Error("资源路径无效或重复");
    paths.add(key);
  }
  const errors = await validateResourcePackageSemantics(doc, media);
  if (errors.length) throw Error("资源包完整性校验失败 " + errors[0].code);
  for (const asset of doc.assets) {
    const bytes = media.get(asset.id)!;
    if (
      +asset.byteLength !== bytes.length ||
      +asset.width * +asset.height > 16000000 ||
      decoder.decode(bytes.subarray(0, 4)) !== "RIFF" ||
      decoder.decode(bytes.subarray(8, 12)) !== "WEBP"
    )
      throw Error("卡图大小或格式不符");
    const bitmap = await createImageBitmap(
      new Blob([bytes.slice().buffer], { type: "image/webp" }),
    );
    const valid =
      bitmap.width === +asset.width && bitmap.height === +asset.height;
    bitmap.close();
    if (!valid) throw Error("图片尺寸不符");
  }
  return doc;
}

export async function readFile(file: File) {
  if (!file.size || file.size > MAX_FILE) throw Error("卡包为空或超过 32 MiB");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.pbres$/i.test(file.name)) return unpack(bytes);
  if (/\.json$/i.test(file.name) && file.size <= 4 * MB)
    return { doc: parseJson(bytes), media: new Map<string, Uint8Array>() };
  throw Error("请选择 JSON（最多 4 MiB）或 .pbres 文件");
}
