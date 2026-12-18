import { it, vi, expect, afterEach } from "vitest";
import { File } from "node:buffer";
import { zipSync, strToU8 } from "fflate";
import { readPackage } from "@/card/market/adapter";
import {
  download,
  publicationId,
  MARKET,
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
    expect(pack.data.variant?.[0].id).toBe(resource.id);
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
