import type { PagesFunction, Response as CfResponse } from "@cloudflare/workers-types"

const UUID_PATTERN = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

function json(body: unknown, status = 200, cacheControl = "no-store"): CfResponse {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
    },
  }) as unknown as CfResponse
}

export const onRequestGet: PagesFunction = async context => {
  const id = typeof context.params?.id === "string" ? context.params.id.trim() : ""
  if (!UUID_PATTERN.test(id)) {
    return json({ error: "发布编号无效" }, 400)
  }

  let upstream: Response
  try {
    upstream = await fetch(`https://daggerheart.cn/api/publications/${id}`, {
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    return json({ error: "无法连接 PbDH 市场" }, 502)
  }

  if (!upstream.ok) {
    return json({ error: "无法获取卡包版本信息" }, upstream.status === 404 ? 404 : 502)
  }

  let payload: unknown
  try {
    payload = await upstream.json()
  } catch {
    return json({ error: "市场返回格式无效" }, 502)
  }

  const pub =
    payload && typeof payload === "object" && "publication" in payload
      ? (payload as { publication?: Record<string, unknown> }).publication
      : undefined
  if (!pub || typeof pub !== "object" || pub.publicationId !== id) {
    return json({ error: "市场返回数据不完整" }, 502)
  }

  return json(
    {
      publicationId: id,
      packageId: typeof pub.packageId === "string" ? pub.packageId : undefined,
      packageVersion: typeof pub.packageVersion === "string" ? pub.packageVersion : undefined,
      updatedAt: typeof pub.updatedAt === "string" ? pub.updatedAt : undefined,
      title: typeof pub.title === "string" ? pub.title : undefined,
      status: typeof pub.status === "string" ? pub.status : undefined,
    },
    200,
    "public, max-age=120",
  )
}
