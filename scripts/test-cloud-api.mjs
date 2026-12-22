// Run against a local `wrangler pages dev` with migrations applied.
import assert from "node:assert/strict"
const base = process.env.CLOUD_TEST_BASE_URL || "http://127.0.0.1:8791"
const host = new URL(base).hostname
if (!["127.0.0.1", "localhost", "codex-dhsheet-p8-5.dhsheet.pages.dev"].includes(host)) throw new Error("Use the local server or the designated preview only")
const username = "cloud_test_" + crypto.randomUUID().replaceAll("-", "").slice(0, 16)
const password = "Synthetic-Cloud-Test-1234"
let assertions = 0
async function call(path, { cookie = "", method = "GET", body, origin = base } = {}) {
  const response = await fetch(base + "/api/cloud/" + path, { method,
    headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined })
  return { response, body: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] }
}
function check(actual, expected) { assert.deepEqual(actual, expected); ++assertions }
const registration = await call("register", { method: "POST", body: { username, password } })
check(registration.response.status, 200)
check(registration.response.headers.get("set-cookie").includes("HttpOnly"), true)
check(registration.response.headers.get("cache-control"), "no-store")
const cookie = registration.cookie
console.log("Synthetic account:", username, registration.body.user.id)
check((await call("snapshot")).response.status, 401)
const first = await call("snapshot", { cookie })
check(first.body, { revision: "0", snapshot: null })
const snapshot = { version: 1, characters: [{ id: "test-one", originId: "test-one", saveName: "API 回归", ruleSetId: "daggerheart",
  createdAt: new Date().toISOString(), lastModified: new Date().toISOString(),
  sheet: { name: "纯文字", ruleSetId: "daggerheart", sheetFormat: "dhsheet/10", level: "1", cards: [],
    characterImage: "data:image/png;base64,NEVER_STORE", companionImage: "blob:NEVER_STORE" } }] }
const uploaded = await call("snapshot", { cookie, method: "PUT", body: { revision: "0", snapshot } })
check(uploaded.response.status, 200)
const saved = await call("snapshot", { cookie })
check(saved.body.snapshot.characters[0].sheet.name, "纯文字")
check(JSON.stringify(saved.body).includes("NEVER_STORE"), false)
check((await call("snapshot", { cookie, method: "PUT", body: { revision: "0", snapshot } })).response.status, 409)
check((await call("snapshot", { cookie })).body.revision, uploaded.body.revision)
check((await call("snapshot", { cookie, method: "PUT", origin: "https://untrusted.example", body: { revision: uploaded.body.revision, snapshot } })).response.status, 403)
const oversized = { ...snapshot, characters: Array.from({ length: 31 }, (_, i) => ({ ...snapshot.characters[0], id: "limit-" + i })) }
check((await call("snapshot", { cookie, method: "PUT", body: { revision: uploaded.body.revision, snapshot: oversized } })).response.status, 400)
snapshot.characters[0].sheet.background = "分块文字🙂".repeat(150000)
const large = await call("snapshot", { cookie, method: "PUT", body: { revision: uploaded.body.revision, snapshot } })
check(large.response.status, 200)
const downloaded = await call("snapshot", { cookie })
check(downloaded.body.snapshot.characters[0].sheet.background, snapshot.characters[0].sheet.background)
const duplicate = await call("register", { method: "POST", body: { username, password } })
check(duplicate.response.status, 409)
const other = await call("register", { method: "POST", body: { username: username + "b", password } })
check(other.response.status, 200)
check((await call("snapshot", { cookie: other.cookie })).body.snapshot, null)
check((await call("logout", { cookie, method: "POST", body: {} })).response.status, 200)
check((await call("snapshot", { cookie })).response.status, 401)
check((await call("snapshot", { cookie, method: "PUT", body: { revision: large.body.revision, snapshot } })).response.status, 401)
const wrong = await call("login", { method: "POST", body: { username, password: password + "wrong" } })
check(wrong.response.status, 401)
const login = await call("login", { method: "POST", body: { username, password } })
check(login.response.status, 200)
check((await call("snapshot", { cookie: login.cookie })).body.revision, large.body.revision)
await call("logout", { cookie: login.cookie, method: "POST", body: {} })
await call("logout", { cookie: other.cookie, method: "POST", body: {} })
console.log(`${assertions} API assertions passed`)
