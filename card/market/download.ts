export const MARKET = "https://daggerheart.cn/pbdh/market";
export const HOPE_PUBLICATION = "01a089e2-2774-714a-ba1a-7a6004adad74";
export const HOPE_PACKAGE = "01a0892f-0e0d-775c-9c85-990bd97c721f";
export const MAX_FILE = 32 * 1024 * 1024;

export function publicationId(link: string) {
  const match =
    /^https:\/\/daggerheart\.cn\/pbdh\/market\/publications\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})(?:\/resources\/[\w.-]+)?\/?$/.exec(
      link.trim(),
    );
  if (!match || /\/\.{1,2}\/?$/.test(link.trim()))
    throw Error("请粘贴 PbDH 市场的卡包详情链接");
  return match[1];
}

export async function download(id: string, timeout = 30000) {
  if (publicationId(MARKET + "/publications/" + id) !== id)
    throw Error("发布编号无效");
  const response = await fetch(
    "https://daggerheart.cn/api/publications/" + id + "/download",
    {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(timeout),
    },
  ).catch(() => {
    throw Error("无法下载，请检查网络、市场是否已开放跨域读取，以及卡包是否仍公开。原卡库未更改。")
  });
  if (!response.ok || !response.body)
    throw Error("无法下载，请检查网络或确认卡包仍在公开发布");
  const reader = response.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > MAX_FILE) {
      await reader.cancel();
      throw Error("卡包超过 32 MiB");
    }
    chunks.push(value.slice().buffer);
  }
  return new File(chunks, id + ".pbres");
}
