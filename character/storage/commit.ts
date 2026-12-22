import { notifyArchivesChanged } from "@/character/cloud/events"

// Compare the exact opened payload, including legacy records without a revision.
// Reading previews or the shared "active" preference must never advance this tab.
let opened: { key: string; raw: string | null } | undefined
export class ArchiveConflict extends Error {
  constructor() { super("其他标签页已更改或删除此存档。本页修改尚未保存。") }
}

export function observeArchive(key: string | null) {
  opened = key ? { key, raw: localStorage.getItem(key) } : undefined
}

export function observedArchiveKey() { return opened?.key }

export function assertArchiveCurrent(key: string) {
  if (opened?.key === key && localStorage.getItem(key) !== opened.raw) throw new ArchiveConflict()
}

// All mutations inside this boundary are synchronous. Restore only touched keys,
// in reverse order, so a quota failure cannot publish an empty or partial archive.
export function commitStorage<T>(keys: string[], change: () => T): T {
  const baseline = opened
  const originals = new Map(keys.map(key => [key, localStorage.getItem(key)]))
  try {
    return change()
  } catch (error) {
    // Never restore this tab's old snapshot over a newer foreign payload.
    const external = opened && originals.has(opened.key) && localStorage.getItem(opened.key) !== opened.raw
      ? opened.key : undefined
    opened = baseline
    for (const [key, previous] of [...originals].reverse()) {
      if (key === external || previous === localStorage.getItem(key)) continue
      if (previous === null) localStorage.removeItem(key)
      else localStorage.setItem(key, previous)
    }
    throw error
  }
}

export function writeVerified(key: string, value: unknown) {
  const json = JSON.stringify(value)
  assertArchiveCurrent(key)
  localStorage.setItem(key, json)
  if (localStorage.getItem(key) !== json) throw new Error("存档回读不一致")
  if (opened?.key === key) opened = { key, raw: json }
  notifyArchivesChanged()
}

export function roomKeys(id: string) {
  return ["dhol", "zoot"].map(platform => platform + "_last_room_code:" + id)
}
