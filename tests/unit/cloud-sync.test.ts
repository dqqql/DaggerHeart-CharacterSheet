import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import type { CloudSnapshot } from "@/character/cloud/model"

const mocks = vi.hoisted(() => ({
  request: vi.fn(), read: vi.fn(), write: vi.fn(), capture: vi.fn(), apply: vi.fn(), flush: vi.fn(),
}))
vi.mock("@/character/cloud/client", () => ({
  CloudApiError: class extends Error { constructor(public status: number, message: string) { super(message) } },
  cloudRequest: mocks.request, readCloud: mocks.read, writeCloud: mocks.write,
}))
vi.mock("@/character/cloud/local", () => ({
  captureLocalSnapshot: mocks.capture, localVersion: () => () => true,
  LocalChanged: class extends Error {},
}))
vi.mock("@/lib/multi-character-storage", () => ({ applyCloudSnapshot: mocks.apply }))
vi.mock("@/lib/sheet-auto-save-bridge", () => ({ flushPendingSheetSaves: mocks.flush }))

function collection(name: string): CloudSnapshot {
  return { version: 1, characters: [{ id: "one", originId: "one", saveName: "旅人", ruleSetId: "daggerheart",
    createdAt: "2026-01-01", lastModified: "2026-01-01", sheet: { ...createDefaultSheetData("daggerheart"), name } }] }
}

describe("account cloud sync lifecycle", () => {
  let sync: typeof import("@/character/cloud/sync")
  let local: CloudSnapshot
  let cloud: CloudSnapshot | null
  let next = 0
  beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    localStorage.clear()
    vi.clearAllMocks()
    local = collection("本地")
    cloud = null
    next = 0
    mocks.request.mockResolvedValue({ user: { id: "user", username: "tester" } })
    mocks.capture.mockImplementation(async () => structuredClone(local))
    mocks.read.mockImplementation(async () => ({ revision: String(next), snapshot: cloud && structuredClone(cloud) }))
    mocks.write.mockImplementation(async snapshot => { cloud = structuredClone(snapshot); return { revision: String(++next) } })
    mocks.apply.mockImplementation(async snapshot => { local = structuredClone(snapshot) })
    sync = await import("@/character/cloud/sync")
  })
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

  it("automatically uploads the complete local collection after registration", async () => {
    await sync.signInCloud("register", "tester", "password-for-tests")
    expect(mocks.write).toHaveBeenCalledOnce()
    expect(cloud).toEqual(local)
    expect(sync.useCloudSync.getState().status).toBe("synced")
  })
  it("never uploads a changed existing collection until a reconciliation choice", async () => {
    cloud = collection("旧版本")
    await sync.signInCloud("login", "tester", "password-for-tests")
    expect(mocks.write).not.toHaveBeenCalled()
    expect(sync.useCloudSync.getState().status).toBe("conflict")
    await sync.resolveCloudConflict("union")
    expect(cloud?.characters).toHaveLength(2)
    expect(local.characters).toHaveLength(2)
    expect(sync.useCloudSync.getState().status).toBe("synced")
  })
  it.each(["local", "cloud"] as const)("resolves with the chosen %s collection", async choice => {
    cloud = collection("云端")
    await sync.signInCloud("login", "tester", "password-for-tests")
    await sync.resolveCloudConflict(choice)
    expect(local.characters[0].sheet.name).toBe(choice === "local" ? "本地" : "云端")
    expect(cloud?.characters[0].sheet.name).toBe(local.characters[0].sheet.name)
    expect(mocks.apply).toHaveBeenCalledTimes(choice === "cloud" ? 1 : 0)
  })
  it("stops uploads immediately on logout and asks again after offline edits", async () => {
    await sync.signInCloud("login", "tester", "password-for-tests")
    await sync.signOutCloud()
    local.characters[0].sheet.name = "退出后修改"
    mocks.write.mockClear()
    await sync.syncNow()
    expect(mocks.write).not.toHaveBeenCalled()
    expect(sync.useCloudSync.getState().user).toBeNull()
    await sync.signInCloud("login", "tester", "password-for-tests")
    expect(sync.useCloudSync.getState().status).toBe("conflict")
    expect(mocks.write).not.toHaveBeenCalled()
  })
  it("ignores an upload response which arrives after logout", async () => {
    await sync.signInCloud("login", "tester", "password-for-tests")
    local.characters[0].sheet.name = "正在上传的编辑"
    let finish!: (value: { revision: string }) => void
    mocks.write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const pending = sync.syncNow()
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"))
    await sync.signOutCloud()
    finish({ revision: "late" })
    await pending
    expect(sync.useCloudSync.getState().user).toBeNull()
    expect(sync.useCloudSync.getState().status).toBe("signed-out")
  })
  it("does not resolve a conflict using outdated local data", async () => {
    cloud = collection("云端")
    await sync.signInCloud("login", "tester", "password-for-tests")
    local.characters[0].sheet.name = "选择前又改了"
    await sync.resolveCloudConflict("local")
    expect(mocks.write).not.toHaveBeenCalled()
    expect(sync.useCloudSync.getState().conflict?.local.characters[0].sheet.name).toBe("选择前又改了")
  })
  it("requires fresh confirmation after a background refresh replaces the pending revision", async () => {
    cloud = collection("旧版")
    await sync.signInCloud("login", "tester", "password-for-tests")
    const approved = sync.captureCloudDecision()
    cloud = collection("另一设备刚改")
    next++
    await sync.syncNow(true)
    await sync.resolveCloudConflict("local", approved)
    expect(mocks.write).not.toHaveBeenCalled()
    expect(sync.useCloudSync.getState().error).toContain("重新确认")
  })
  it("requires fresh confirmation when another tab changes the local selection of versions", async () => {
    cloud = collection("云端")
    await sync.signInCloud("login", "tester", "password-for-tests")
    const approved = sync.captureCloudDecision()
    local = collection("新本地版本")
    await sync.syncNow(true)
    await sync.resolveCloudConflict("cloud", approved)
    expect(mocks.apply).not.toHaveBeenCalled()
    expect(mocks.write).not.toHaveBeenCalled()
    expect(sync.useCloudSync.getState().error).toContain("重新确认")
  })
  it("invalidates a confirmation even when signing back into the same account", async () => {
    cloud = collection("旧版")
    await sync.signInCloud("login", "tester", "password-for-tests")
    const approved = sync.captureCloudDecision()
    await sync.signOutCloud()
    await sync.signInCloud("login", "tester", "password-for-tests")
    await sync.resolveCloudConflict("cloud", approved)
    expect(mocks.apply).not.toHaveBeenCalled()
    expect(mocks.write).not.toHaveBeenCalled()
  })
  it("handles another device's conditional-write conflict without overwriting it", async () => {
    const { CloudApiError } = await import("@/character/cloud/client")
    await sync.signInCloud("login", "tester", "password-for-tests")
    local.characters[0].sheet.name = "设备 A"
    cloud = collection("设备 B")
    mocks.write.mockRejectedValueOnce(new CloudApiError(409, "其他设备已修改"))
    await sync.syncNow()
    expect(sync.useCloudSync.getState().status).toBe("conflict")
    expect(cloud.characters[0].sheet.name).toBe("设备 B")
  })
})
