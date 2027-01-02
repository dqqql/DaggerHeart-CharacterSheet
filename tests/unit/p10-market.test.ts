import { it, vi, expect, afterEach } from "vitest";
import { File } from "node:buffer";
import { zipSync, strToU8 } from "fflate";
import { readFile } from "@/card/market/archive";
import type { ResourcePackageLogicalDocument } from "@/card/market/contract";
import { sheetResourceId } from "@/card/utils/hope-fear-identity";
import aliases from "@/card/utils/hope-fear-ids.json";
import { readBundledHopeFear } from "@/card/market/bundled";
import { convert, readPackage } from "@/card/market/adapter";
import {
  download,
  publicationId,
  MARKET,
  HOPE_PACKAGE,
  HOPE_PUBLICATION,
} from "@/card/market/download";
import fixture from "../fixtures/pbdh-minimal.json";

afterEach(() => vi.unstubAllGlobals());

const url = MARKET + "/publications/" + HOPE_PUBLICATION;
it("only recognizes public market links", () => {
  expect(publicationId(url)).toBe(HOPE_PUBLICATION);
  expect(publicationId(url + "/resources/demo")).toBe(HOPE_PUBLICATION);
  for (const invalid of [
    url.replace("https", "http"),
    url.replace(".cn", ".cn.example.org"),
    url + "/../x",
    url + "?a=1",
    url + "#x",
    MARKET,
    "https://localhost/",
  ])
    expect(() => publicationId(invalid)).toThrow();
});

it("downloads anonymously without forwarding the sheet URL or following redirects", async () => {
  const fetcher = vi.fn(async () => new Response("test"));
  vi.stubGlobal("fetch", fetcher);
  await download(HOPE_PUBLICATION);
  expect(fetcher).toHaveBeenCalledWith(
    "https://daggerheart.cn/api/publications/" + HOPE_PUBLICATION + "/download",
    expect.objectContaining({
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    }),
  );
  await expect(download("../private")).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

function file(bytes: Uint8Array, name = "test.pbres") {
  return new File([bytes], name) as unknown as globalThis.File;
}
const { resources, ...root } = fixture;
const { path, ...resource } = resources[0];
function archive(entry = path, value = resource) {
  return file(
    zipSync({
      "package.json": strToU8(JSON.stringify(root)),
      [entry]: strToU8(JSON.stringify(value)),
    }),
  );
}
it("reads the upstream 1.1.0 conformance snapshot in both encodings", async () => {
  for (const input of [
    archive(),
    file(strToU8(JSON.stringify(fixture)), "demo.json"),
  ]) {
    const pack = await readPackage(input);
    expect(pack.data.variant?.[0].id).toBe("pb:" + root.package.id + ":0:" + resource.id);
    expect(pack.data.packageId).toBe(root.package.id);
  }
});
it("rejects tampering, traversal, unknown versions and retired containers", async () => {
  await expect(
    readPackage(archive(path, { ...resource, id: "changed" })),
  ).rejects.toThrow(/完整性/);
  await expect(readPackage(archive("../demo.json"))).rejects.toThrow(/路径/);
  await expect(
    readPackage(
      file(
        strToU8(JSON.stringify({ ...fixture, contractVersion: "9" })),
        "demo.json",
      ),
    ),
  ).rejects.toThrow();
  for (const ext of ["zip", "dhcb"])
    await expect(
      readPackage(file(new Uint8Array([1]), "old." + ext)),
    ).rejects.toThrow();
});
it("accepts grouped JSON and rejects remote images", async () => {
  const demo = {
    name: "旅人",
    domain: [
      {
        id: "demo",
        名称: "旅人",
        领域: "骸骨",
        等级: 1,
        属性: "能力",
        回想: 0,
        描述: "测试",
        imageUrl: "",
      },
    ],
  };
  const read = () =>
    readPackage(file(strToU8(JSON.stringify(demo)), "demo.json"));
  expect((await read()).data.domain?.[0].名称).toBe("旅人");
  demo.domain[0].imageUrl = "https://example.org/tracker";
  await expect(read()).rejects.toThrow();
});

it("keeps the preset IDs scoped to the bundled package and group", async () => {
  const {data: fallback} = await readBundledHopeFear();
  const local = (["profession", "ancestry", "community", "subclass", "domain"] as const)
    .flatMap(group => fallback[group]!.map(card => [group, card.id]));
  expect(Object.values(aliases).sort()).toEqual(local.sort());
  for (const [id, [group, slug]] of Object.entries(aliases)) {
    expect(sheetResourceId(HOPE_PACKAGE, group, id)).toBe(slug);
    expect(sheetResourceId("other", group, id)).toBe(id);
    expect(sheetResourceId(HOPE_PACKAGE, "variant", id)).toBe(id);
  }
});

it("keeps unfamiliar data as readable variants without inventing rules", () => {
  for (const [id, version, data] of [
    ["职业", "1.0.1", [false, 0]],
    ["职业", "1.0.1", { 名称: "缺少数值", 生命点: 0 }],
    ["武器", "9.0.0", { 名称: "新版", 类型: "主武器", 位阶: 1, 伤害: "1d6" }],
    ["自由", "1.0.1", null],
  ]) {
    const doc = { ...root, resources: [{ ...resources[0], template: { id, version }, data }] };
    const pack = convert(doc as ResourcePackageLogicalDocument, new Map());
    expect(pack.data.profession).toHaveLength(0);
    expect(pack.equipment.weapons).toHaveLength(0);
    expect(pack.data.variant?.[0]).toMatchObject({ id: "pb:" + root.package.id + ":0:" + resource.id, 效果: expect.any(String) });
  }
});

it("limits each archived JSON to 8 MiB", async () => {
  const large = (mb: number) => archive(path, { ...resource, data: { text: "x".repeat(mb * 1024 * 1024) } });
  await expect(readFile(large(3))).resolves.toBeDefined();
  await expect(readFile(large(8))).rejects.toThrow(/大小/);
});

it("reads the free-card content array emitted by the PbDH dhsheet JSON exporter", async () => {
  const doc = {
    name: "示例",
    variant: [{ id: "v", 名称: "规则", 类型: "自由", 内容: [{ 文字: "保留段落" }] }],
  };
  const pack = await readPackage(file(strToU8(JSON.stringify(doc)), "cards.json"));
  expect(pack.data.variant?.[0].效果).toContain("保留段落");
});

it("formats PbDH free cards cleanly without duplicating header fields or raw content prefixes", () => {
  const freeCards = [
    {
      ...resources[0],
      id: "beast-1",
      template: { id: "自由", version: "1.1.0" },
      data: {
        不谐: "奥术/利刃",
        位阶: "1/新手",
        内容: [
          {
            描述: "**啄击（利刃）：**近战范围；d8+2 物理伤害。\n\n**追猎：**花费 1 希望点。",
          },
        ],
        同谐: "贤者/辉耀/勇气",
        名称: "盯盯鸮（初始）",
        唤出费用: "0",
        指挥属性: "敏捷",
        类型: "刃契兽",
      },
    },
    {
      ...resources[0],
      id: "enchant-1",
      template: { id: "自由", version: "1.1.0" },
      data: {
        位阶: "2",
        内容: [
          {
            名称: "规则",
            描述: "你可以将此附魔施加于一面盾牌或一件护甲上。",
          },
        ],
        原文: "Bulwark Enchantment",
        名称: "壁垒附魔",
        归属职业: "魔器师",
        简介: "魔法附魔附表",
        类型: "特殊卡牌",
        额外备注: "自定义保留字段",
      },
    },
  ];
  const doc = { ...root, resources: freeCards };
  const pack = convert(doc as unknown as ResourcePackageLogicalDocument, new Map());
  const [beast, enchant] = pack.data.variant ?? [];

  expect(beast.名称).toBe("盯盯鸮（初始）");
  expect(beast.类型).toBe("刃契兽");
  expect(beast.简略信息).toEqual({
    item1: "位阶：1/新手",
    item2: "指挥属性：敏捷",
    item3: "唤出费用：0",
  });
  expect(beast.效果).not.toContain("名称：");
  expect(beast.效果).not.toContain("类型：");
  expect(beast.效果).not.toContain("内容：");
  expect(beast.效果).not.toContain("描述：");
  expect(beast.效果).not.toContain("---");
  expect(beast.效果).toContain(
    "**位阶**：1/新手\n**指挥属性**：敏捷\n**唤出费用**：0\n**同谐**：贤者/辉耀/勇气\n**不谐**：奥术/利刃",
  );
  expect(beast.效果).toContain("**啄击（利刃）：** 近战范围");
  expect(beast.效果).toContain("**追猎：** 花费 1 希望点");

  expect(enchant.名称).toBe("壁垒附魔");
  expect(enchant.简略信息).toEqual({
    item1: "位阶：2",
    item2: "归属职业：魔器师",
    item3: "额外备注：自定义保留字段",
  });
  expect(enchant.效果).toContain("魔法附魔附表 · Bulwark Enchantment");
  expect(enchant.效果).toContain("**位阶**：2\n**归属职业**：魔器师\n**额外备注**：自定义保留字段");
  expect(enchant.效果).toContain("**规则**\n你可以将此附魔施加于一面盾牌或一件护甲上。");
  expect(enchant.效果).toContain("自定义保留字段");
  expect(enchant.效果).not.toContain("内容：");
  expect(enchant.效果).not.toContain("名称：规则");
  expect(enchant.效果).not.toContain("---");
});
