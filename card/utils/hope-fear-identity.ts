import type { BatchInfo } from "../stores/store-types"

export function isHopeFearBatch(batch: Pick<BatchInfo, "name" | "fileName" | "packageId" | "isSystemBatch">) {
  if (batch.isSystemBatch) return false
  if (batch.packageId) return batch.packageId === "hope-fear-v1"
  const normalize = (value: string) => value.normalize("NFKC").replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase()
  return normalize(batch.name) === "希望与恐惧" || /^希望与恐惧(?:srd车卡器|dhsheet)卡包v[\d.]+json$/.test(normalize(batch.fileName))
}
