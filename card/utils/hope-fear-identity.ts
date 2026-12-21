import { HOPE_PACKAGE } from "../market/download"
import aliases from "./hope-fear-ids.json"
import type { BatchInfo } from "../stores/store-types"

export function isHopeFearBatch(batch: Pick<BatchInfo, "name" | "fileName" | "packageId" | "isSystemBatch">) {
  return !batch.isSystemBatch && batch.packageId === HOPE_PACKAGE
}

// Public Hope & Fear resources, including split ancestry features (UUID + ordinal).
// Keep the original sheet IDs used by profession presets and existing selections.
export function sheetResourceId(packageId: string | undefined, type: string, id: string) {
  if (packageId !== HOPE_PACKAGE || !Object.hasOwn(aliases, id)) return id
  const [group, local] = aliases[id as keyof typeof aliases]
  return group === type ? local : id
}
