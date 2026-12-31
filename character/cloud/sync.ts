import { create } from "zustand"
import { CloudApiError, cloudRequest, readCloud, writeCloud, type CloudUser } from "./client"
import { canUseUnion, snapshotContent, unionSnapshots, type CloudSnapshot, type Resolution } from "./model"
import { captureLocalSnapshot, localVersion, LocalChanged } from "./local"
import { ARCHIVES_CHANGED } from "./events"
import { applyCloudSnapshot } from "@/lib/multi-character-storage"
import { flushPendingSheetSaves } from "@/lib/sheet-auto-save-bridge"

interface Conflict { local: CloudSnapshot; cloud: CloudSnapshot; revision: string }
type Status = "checking" | "signed-out" | "syncing" | "synced" | "conflict" | "error"
interface State {
  user: CloudUser | null
  status: Status
  busy: boolean
  error: string
  conflict: Conflict | null
  lastSynced: string | null
}
export const useCloudSync = create<State>(() => ({ user: null, status: "checking", busy: false,
  error: "", conflict: null, lastSynced: null }))
const set = useCloudSync.setState
const PAUSED = "p10_cloud_signed_out"
const ACCOUNT_CHANGED = "p10_cloud_account_changed"
let epoch = 0
let revision = "0"
let lastContent = ""
let ready = false
let working = false
let running = false
let timer: ReturnType<typeof setTimeout> | undefined
let controller = new AbortController()

function invalidate() {
  ++epoch
  ready = false
  working = false
  controller.abort()
  controller = new AbortController()
  if (timer) clearTimeout(timer)
}
function current(ticket: number) { return ticket === epoch && localStorage.getItem(PAUSED) !== "1" }
function synced(snapshot: CloudSnapshot, nextRevision: string) {
  revision = nextRevision
  lastContent = snapshotContent(snapshot)
  ready = true
  set({ status: "synced", conflict: null, error: "", lastSynced: new Date().toISOString() })
}
function failed(error: unknown, ticket: number) {
  if (!current(ticket)) return
  if (error instanceof DOMException && error.name === "AbortError") return
  if (error instanceof CloudApiError && error.status === 401) {
    ready = false
    set({ user: null, status: "signed-out", conflict: null, error: error.message })
  } else if (error instanceof LocalChanged) {
    schedule()
  } else {
    set({ status: "error", error: error instanceof Error ? error.message : "云同步失败，本地修改已保留" })
  }
}
function conflict(local: CloudSnapshot, cloud: CloudSnapshot, cloudRevision: string) {
  ready = false
  set({ status: "conflict", conflict: { local, cloud, revision: cloudRevision }, error: "" })
}
async function reconcile(ticket: number) {
  const remote = await readCloud(controller.signal)
  if (!current(ticket)) return
  const local = await captureLocalSnapshot()
  if (!current(ticket)) return
  if (remote.snapshot === null) {
    const written = await writeCloud(local, remote.revision, controller.signal)
    if (current(ticket)) synced(local, written.revision)
  } else if (snapshotContent(local) === snapshotContent(remote.snapshot)) {
    synced(local, remote.revision)
  } else {
    conflict(local, remote.snapshot, remote.revision)
  }
}
function schedule() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { timer = undefined; void syncNow() }, 1000)
}

export async function syncNow(checkRemote = false) {
  if (!useCloudSync.getState().user || working || localStorage.getItem(PAUSED) === "1") return
  const ticket = epoch
  const wasReady = ready
  working = true
  try {
    if (!ready) { await reconcile(ticket); return }
    const local = await captureLocalSnapshot()
    if (!current(ticket)) return
    if (snapshotContent(local) === lastContent) {
      if (checkRemote) await reconcile(ticket)
      return
    }
    set({ status: "syncing", error: "" })
    try {
      const written = await writeCloud(local, revision, controller.signal)
      if (current(ticket)) {
        synced(local, written.revision)
        schedule() // Catch edits made while the upload was in flight.
      }
    } catch (error) {
      if (error instanceof CloudApiError && error.status === 409) await reconcile(ticket)
      else throw error
    }
  } catch (error) { failed(error, ticket) }
  finally {
    if (ticket === epoch) {
      working = false
      if (wasReady && ready && useCloudSync.getState().status === "syncing") set({ status: "synced" })
    }
  }
}

// The dialog may outlive a focus refresh, a cross-tab edit or even a login.
export function captureCloudDecision() {
  const { user, conflict } = useCloudSync.getState()
  const ticket = epoch
  const account = localStorage.getItem(ACCOUNT_CHANGED)
  const unchanged = localVersion()
  return () => {
    const state = useCloudSync.getState()
    return current(ticket) && account === localStorage.getItem(ACCOUNT_CHANGED) &&
      user?.id === state.user?.id && conflict && state.conflict &&
      conflict.revision === state.conflict.revision && unchanged() &&
      snapshotContent(conflict.local) === snapshotContent(state.conflict.local)
  }
}

const changedMessage = "账号或存档已变化，本次选择已取消，请核对后重新确认。"

export async function resolveCloudConflict(choice: Resolution, stillValid = captureCloudDecision()) {
  const pending = useCloudSync.getState().conflict
  if (!pending || !useCloudSync.getState().user) return
  if (working || !stillValid()) {
    set({ error: changedMessage })
    return
  }
  working = true
  const ticket = epoch
  set({ busy: true, error: "" })
  try {
    const local = await captureLocalSnapshot()
    if (!current(ticket)) return
    if (!stillValid() || snapshotContent(local) !== snapshotContent(pending.local)) {
      await reconcile(ticket)
      if (current(ticket)) set({ error: changedMessage })
      return
    }
    const target = choice === "local" ? local : choice === "cloud" ? pending.cloud : unionSnapshots(local, pending.cloud)
    if (!canUseUnion(target)) throw new Error("合并后某套规则超过 30 张，请选择一种覆盖方式")
    const unchanged = localVersion()
    // Even downloading requires the same revision: the cloud may have changed since the dialog opened.
    const written = await writeCloud(target, pending.revision, controller.signal)
    if (!current(ticket)) return
    if (choice !== "local") await applyCloudSnapshot(target, () => current(ticket) && unchanged())
    if (current(ticket)) { synced(target, written.revision); schedule() }
  } catch (error) {
    if (current(ticket) && error instanceof CloudApiError && error.status === 409) {
      try {
        await reconcile(ticket)
        if (current(ticket)) set({ error: changedMessage })
      } catch (next) { failed(next, ticket) }
    } else failed(error, ticket)
  } finally {
    if (ticket === epoch) { working = false; set({ busy: false }) }
  }
}

export async function signInCloud(mode: "login" | "register", username: string, password: string) {
  if (useCloudSync.getState().busy) return
  invalidate()
  const ticket = epoch
  set({ busy: true, error: "", conflict: null, status: "checking" })
  try {
    const response = await cloudRequest<{ user: CloudUser }>(mode, { method: "POST", body: { username, password }, signal: controller.signal })
    if (ticket !== epoch) return
    localStorage.removeItem(PAUSED)
    localStorage.setItem(ACCOUNT_CHANGED, crypto.randomUUID())
    set({ user: response.user, status: "syncing" })
    working = true
    await reconcile(ticket)
    if (current(ticket) && ready) schedule()
  } catch (error) {
    if (ticket === epoch) {
      if (!useCloudSync.getState().user) set({ status: "signed-out", error: error instanceof Error ? error.message : "登录失败" })
      else failed(error, ticket)
    }
  } finally {
    if (ticket === epoch) { working = false; set({ busy: false }) }
  }
}

export async function signOutCloud() {
  invalidate() // Stop sending data before flushing any remaining local edits.
  localStorage.setItem(PAUSED, "1")
  set({ user: null, status: "signed-out", conflict: null, lastSynced: null, error: "", busy: true })
  try { flushPendingSheetSaves() } catch { /* Local save UI already reports this. */ }
  try { await cloudRequest("logout", { method: "POST", body: {} }) }
  catch { set({ error: "已停止本机同步；服务端注销暂未完成，下次登录时会注销旧会话。" }) }
  finally { set({ busy: false }) }
}

async function restoreSession() {
  if (localStorage.getItem(PAUSED) === "1") { set({ status: "signed-out", user: null }); return }
  const ticket = epoch
  set({ status: "checking" })
  try {
    const result = await cloudRequest<{ user: CloudUser }>("session", { signal: controller.signal })
    if (!current(ticket)) return
    set({ user: result.user, status: "syncing" })
    working = true
    await reconcile(ticket)
  } catch (error) {
    if (current(ticket)) {
      if (error instanceof CloudApiError && error.status === 401) set({ user: null, status: "signed-out", error: "" })
      else if (useCloudSync.getState().user) failed(error, ticket)
      else set({ status: "signed-out", error: error instanceof Error ? error.message : "暂时无法连接云存档" })
    }
  } finally { if (ticket === epoch) working = false }
}

export function startCloudSync() {
  if (running) return () => {}
  running = true
  void restoreSession()
  const localChange = () => {
    if (ready || useCloudSync.getState().conflict) schedule()
  }
  const storage = (event: StorageEvent) => {
    if (event.key === PAUSED || event.key === ACCOUNT_CHANGED) {
      invalidate()
      set({ user: null, conflict: null, status: "signed-out", busy: false, error: "" })
      if (localStorage.getItem(PAUSED) !== "1") void restoreSession()
    } else if (!event.key || event.key.startsWith("p10_character_")) localChange()
  }
  const online = () => { if (useCloudSync.getState().user) void syncNow(true); else void restoreSession() }
  const poll = window.setInterval(() => { if (document.visibilityState === "visible" && ready) void syncNow(true) }, 30_000)
  window.addEventListener(ARCHIVES_CHANGED, localChange)
  window.addEventListener("storage", storage)
  window.addEventListener("online", online)
  window.addEventListener("focus", online)
  return () => {
    running = false
    invalidate()
    clearInterval(poll)
    window.removeEventListener(ARCHIVES_CHANGED, localChange)
    window.removeEventListener("storage", storage)
    window.removeEventListener("online", online)
    window.removeEventListener("focus", online)
  }
}
