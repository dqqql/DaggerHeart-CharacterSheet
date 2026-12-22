import type { D1Database, PagesFunction } from "@cloudflare/workers-types"
import { pbkdf2, randomBytes, timingSafeEqual, createHash } from "node:crypto"
import { cloudSnapshotSchema, CLOUD_MAX_BYTES } from "../../../character/cloud/model"
import { textOnlySheet } from "../../../character/cloud/text-only"
import type { SheetData } from "../../../lib/sheet-data"

interface Env { CLOUD_DB?: D1Database }
const SESSION_SECONDS = 30 * 24 * 60 * 60
const ITERATIONS = 600_000
const CHUNK_LENGTH = 512 * 1024
const COOKIE = "dh_cloud_session"
class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
const digest = (value: string) => createHash("sha256").update(value).digest("hex")
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    pbkdf2(password, salt, ITERATIONS, 32, "sha256", (error, key) => error ? reject(error) : resolve(key))
  })
}
async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex")
  return `pbkdf2-sha256$${ITERATIONS}$${salt}$${(await derive(password, salt)).toString("hex")}`
}
async function verifyPassword(password: string, stored: string) {
  const [scheme, rounds, salt, hash] = stored.split("$")
  if (scheme !== "pbkdf2-sha256" || Number(rounds) !== ITERATIONS || !salt || !/^[a-f0-9]{64}$/.test(hash ?? "")) return false
  return timingSafeEqual(await derive(password, salt), Buffer.from(hash, "hex"))
}
function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: {
    "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", ...extra,
  } })
}
function cookie(request: Request, token: string, maxAge = SESSION_SECONDS) {
  return `${COOKIE}=${token}; Path=/api/cloud; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`
}
function sessionHash(request: Request) {
  const token = request.headers.get("Cookie")?.split(";").map(part => part.trim()).find(part => part.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1)
  return token && /^[a-f0-9]{64}$/.test(token) ? digest(token) : ""
}
async function boundedJSON(request: Request, limit: number) {
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) throw new ApiError(415, "请求必须使用 JSON")
  if (Number(request.headers.get("Content-Length") || 0) > limit) throw new ApiError(413, "角色数据过大，云端每个账号最多保存 16 MiB JSON")
  if (!request.body) throw new ApiError(400, "请求内容为空")
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) { await reader.cancel(); throw new ApiError(413, "角色数据过大，云端每个账号最多保存 16 MiB JSON") }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  try { return JSON.parse(new TextDecoder().decode(bytes)) }
  catch { throw new ApiError(400, "JSON 格式无效") }
}
async function limit(db: D1Database, key: string, max: number, seconds: number) {
  const now = Date.now()
  const result = await db.prepare(`INSERT INTO cloud_rate_limits(key, count, expires_at) VALUES (?1, 1, ?2)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN expires_at <= ?3 THEN 1 ELSE count + 1 END,
    expires_at = CASE WHEN expires_at <= ?3 THEN ?2 ELSE expires_at END RETURNING count`).bind(key, now + seconds * 1000, now).first<{ count: number }>()
  if (!result || result.count > max) throw new ApiError(429, "操作过于频繁，请稍后再试")
}
async function authenticate(db: D1Database, request: Request) {
  const hash = sessionHash(request)
  const user = await db.prepare(`SELECT u.id, u.username FROM cloud_sessions s JOIN cloud_users u ON u.id=s.user_id
    WHERE s.token_hash=?1 AND s.expires_at>?2`).bind(hash, Date.now()).first<{ id: string; username: string }>()
  if (!user) throw new ApiError(401, "登录已过期，请重新登录；本地修改已保留")
  return { ...user, hash }
}
async function createSession(db: D1Database, userId: string) {
  const token = randomBytes(32).toString("hex")
  await db.prepare("INSERT INTO cloud_sessions(token_hash,user_id,expires_at) VALUES (?1,?2,?3)")
    .bind(digest(token), userId, Date.now() + SESSION_SECONDS * 1000).run()
  return token
}
export const onRequest: PagesFunction<Env> = async context => {
  const request = context.request as unknown as Request
  try {
    const db = context.env.CLOUD_DB
    if (!db) throw new ApiError(503, "此站点尚未配置云存档服务，本地存档仍可使用")
    const url = new URL(request.url)
    const action = url.pathname.replace(/^\/api\/cloud\/?/, "").replace(/\/$/, "")
    if (!["GET", "POST", "PUT"].includes(request.method)) throw new ApiError(405, "请求方法不支持")
    if (request.method !== "GET") {
      const origin = request.headers.get("Origin")
      if (origin !== url.origin) throw new ApiError(403, "请求来源无效，请从当前站点重试")
      if (request.headers.get("Sec-Fetch-Site") === "cross-site") throw new ApiError(403, "请求来源无效")
    }
    if ((action === "register" || action === "login") && request.method === "POST") {
      await limit(db, "auth-ip:" + (request.headers.get("CF-Connecting-IP") || "local"), 30, 600)
      const input = await boundedJSON(request, 4096)
      const username = typeof input?.username === "string" ? input.username.trim().normalize("NFKC") : ""
      const password = typeof input?.password === "string" ? input.password : ""
      if (!/^[\p{L}\p{N}_-]{3,32}$/u.test(username) || password.length < 10 || password.length > 128) {
        throw new ApiError(400, "账号须为 3–32 位文字、数字、下划线或短横线；密码须为 10–128 位")
      }
      await limit(db, "auth-user:" + digest(username.toLowerCase()), 10, 600)
      let user: { id: string; username: string }
      if (action === "register") {
        await limit(db, "register-ip:" + (request.headers.get("CF-Connecting-IP") || "local"), 5, 3600)
        const id = crypto.randomUUID()
        const hash = await hashPassword(password)
        try {
          await db.batch([
            db.prepare("INSERT INTO cloud_users(id,username,password_hash,created_at) VALUES (?1,?2,?3,?4)").bind(id, username.toLowerCase(), hash, Date.now()),
            db.prepare("INSERT INTO cloud_heads(user_id,revision) VALUES (?1,'0')").bind(id),
          ])
        } catch (error) {
          if (String(error).includes("UNIQUE")) throw new ApiError(409, "此账号已被注册，请换一个账号或直接登录")
          throw error
        }
        user = { id, username: username.toLowerCase() }
      } else {
        const found = await db.prepare("SELECT id,username,password_hash FROM cloud_users WHERE username=?1 COLLATE NOCASE")
          .bind(username.toLowerCase()).first<{ id: string; username: string; password_hash: string }>()
        // Run the same password work for unknown names; never return account existence on login.
        const valid = await verifyPassword(password, found?.password_hash ?? `pbkdf2-sha256$${ITERATIONS}$00000000000000000000000000000000$${"0".repeat(64)}`)
        if (!found || !valid) throw new ApiError(401, "账号或密码不正确")
        user = { id: found.id, username: found.username }
      }
      await db.prepare("DELETE FROM cloud_sessions WHERE token_hash=?1").bind(sessionHash(request)).run()
      const token = await createSession(db, user.id)
      context.waitUntil(Promise.all([
        db.prepare("DELETE FROM cloud_sessions WHERE expires_at<=?1").bind(Date.now()).run(),
        db.prepare("DELETE FROM cloud_rate_limits WHERE expires_at<=?1").bind(Date.now()).run(),
      ]))
      return json({ user }, 200, { "Set-Cookie": cookie(request, token) }) as never
    }
    if (action === "logout" && request.method === "POST") {
      await db.prepare("DELETE FROM cloud_sessions WHERE token_hash=?1").bind(sessionHash(request)).run()
      return json({ ok: true }, 200, { "Set-Cookie": cookie(request, "", 0) }) as never
    }
    const user = await authenticate(db, request)
    if (action === "session" && request.method === "GET") return json({ user: { id: user.id, username: user.username } }) as never
    if (action === "snapshot" && request.method === "GET") {
      const [head, chunks] = await db.batch([
        db.prepare("SELECT revision FROM cloud_heads WHERE user_id=?1").bind(user.id),
        db.prepare(`SELECT content FROM cloud_chunks WHERE user_id=?1 AND revision=(SELECT revision FROM cloud_heads WHERE user_id=?1) ORDER BY position`).bind(user.id),
      ])
      const revision = (head.results[0] as { revision: string } | undefined)?.revision
      if (!revision) throw new ApiError(500, "云端存档目录读取失败，请稍后重试")
      const text = (chunks.results as { content: string }[]).map(chunk => chunk.content).join("")
      if (revision !== "0" && !text) throw new ApiError(503, "云端角色集合暂时无法读取，本地存档已保留")
      return json({ revision, snapshot: text ? JSON.parse(text) : null }) as never
    }
    if (action === "snapshot" && request.method === "PUT") {
      await limit(db, "sync:" + user.id, 120, 60)
      const input = await boundedJSON(request, CLOUD_MAX_BYTES + 1024)
      if (typeof input?.revision !== "string" || input.revision.length > 64) throw new ApiError(400, "缺少云端版本号")
      const parsed = cloudSnapshotSchema.safeParse(input.snapshot)
      if (!parsed.success) throw new ApiError(400, "角色集合格式无效，或某套规则超过 30 张")
      const text = JSON.stringify({ ...parsed.data, characters: parsed.data.characters.map(item => ({
        ...item, sheet: textOnlySheet(item.sheet as unknown as SheetData),
      })) })
      if (new TextEncoder().encode(text).byteLength > CLOUD_MAX_BYTES) throw new ApiError(413, "角色数据过大，云端每个账号最多保存 16 MiB JSON")
      const revision = crypto.randomUUID()
      const operations = [db.prepare(`UPDATE cloud_heads SET revision=?1 WHERE user_id=?2 AND revision=?3
        AND EXISTS(SELECT 1 FROM cloud_sessions WHERE token_hash=?4 AND user_id=?2 AND expires_at>?5)`)
        .bind(revision, user.id, input.revision, user.hash, Date.now()),
      db.prepare("DELETE FROM cloud_chunks WHERE user_id=?1 AND (SELECT revision FROM cloud_heads WHERE user_id=?1)=?2").bind(user.id, revision)]
      for (let i = 0; i < text.length; i += CHUNK_LENGTH) {
        operations.push(db.prepare(`INSERT INTO cloud_chunks(user_id,revision,position,content)
          SELECT ?1,?2,?3,?4 WHERE (SELECT revision FROM cloud_heads WHERE user_id=?1)=?2`)
          .bind(user.id, revision, i / CHUNK_LENGTH, text.slice(i, i + CHUNK_LENGTH)))
      }
      const result = await db.batch(operations)
      if (result[0].meta.changes !== 1) {
        await authenticate(db, request)
        throw new ApiError(409, "云端已被其他设备修改，请重新选择同步方式")
      }
      return json({ revision }) as never
    }
    throw new ApiError(404, "接口不存在")
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status) as never
    console.error("Cloud archive request failed", error)
    return json({ error: "云存档服务暂时不可用，本地数据已保留，请稍后重试" }, 503) as never
  }
}
