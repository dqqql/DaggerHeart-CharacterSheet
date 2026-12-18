import { HOPE_PACKAGE } from "../market/download"
import type { BatchInfo } from "../stores/store-types"

export function isHopeFearBatch(batch: Pick<BatchInfo, "name" | "fileName" | "packageId" | "isSystemBatch">) {
  return !batch.isSystemBatch && batch.packageId === HOPE_PACKAGE
}
