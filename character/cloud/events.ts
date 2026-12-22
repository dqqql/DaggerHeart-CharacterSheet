export const ARCHIVES_CHANGED = "dhsheet:archives-changed"
let queued = false
export function notifyArchivesChanged() {
  if (queued || typeof window === "undefined") return
  queued = true
  queueMicrotask(() => {
    queued = false
    window.dispatchEvent(new Event(ARCHIVES_CHANGED))
  })
}
export const CLOUD_APPLIED = "dhsheet:cloud-applied"
