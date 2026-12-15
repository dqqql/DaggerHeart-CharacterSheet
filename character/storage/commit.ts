// All mutations inside this boundary are synchronous. Restore only touched keys,
// in reverse order, so a quota failure cannot publish an empty or partial archive.
export function commitStorage<T>(keys: string[], change: () => T): T {
  const originals = new Map(keys.map(key => [key, localStorage.getItem(key)]))
  try {
    return change()
  } catch (error) {
    for (const [key, previous] of [...originals].reverse()) {
      if (previous === localStorage.getItem(key)) continue
      if (previous === null) localStorage.removeItem(key)
      else localStorage.setItem(key, previous)
    }
    throw error
  }
}

export function writeVerified(key: string, value: unknown) {
  const json = JSON.stringify(value)
  localStorage.setItem(key, json)
  if (localStorage.getItem(key) !== json) throw new Error("存档回读不一致")
}

export function roomKeys(id: string) {
  return ["dhol", "zoot"].map(platform => platform + "_last_room_code:" + id)
}
