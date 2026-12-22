import { CLOUD_MAX_BYTES, cloudSnapshotSchema, type CloudRecord, type CloudSnapshot } from "./model"

export interface CloudUser { id: string; username: string }
export class CloudApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export async function cloudRequest<T>(path: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const body = options.body === undefined ? undefined : JSON.stringify(options.body)
  if (body && new TextEncoder().encode(body).byteLength > CLOUD_MAX_BYTES + 1024) {
    throw new Error("角色文字数据超过云端 16 MiB 上限，请先精简内容")
  }
  const response = await fetch("/api/cloud/" + path, { method: options.method ?? "GET", credentials: "same-origin",
    cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined,
    body, signal: options.signal })
  let result
  try { result = await response.json() }
  catch { throw new Error("云存档服务响应异常，请稍后重试") }
  if (!response.ok) throw new CloudApiError(response.status, result.error || "云存档请求失败")
  return result as T
}
export async function readCloud(signal?: AbortSignal): Promise<CloudRecord> {
  const result = await cloudRequest<CloudRecord>("snapshot", { signal })
  if (typeof result.revision !== "string" || (result.snapshot !== null && !cloudSnapshotSchema.safeParse(result.snapshot).success)) {
    throw new Error("云端存档格式无效，本地存档已保留")
  }
  return result
}
export function writeCloud(snapshot: CloudSnapshot, revision: string, signal?: AbortSignal) {
  return cloudRequest<{ revision: string }>("snapshot", { method: "PUT", body: { revision, snapshot }, signal })
}
