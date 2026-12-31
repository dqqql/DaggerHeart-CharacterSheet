import { MAX_SAVE_NAME } from "../storage/archive-name"
import { z } from "zod"
import type { SheetData } from "@/lib/sheet-data"

export const CLOUD_CHARACTER_LIMIT = 30
export const CLOUD_MAX_BYTES = 16 * 1024 * 1024
export const cloudCharacterSchema = z.object({
  id: z.string().min(1).max(128),
  originId: z.string().min(1).max(128),
  saveName: z.string().min(1).max(MAX_SAVE_NAME),
  ruleSetId: z.enum(["daggerheart", "rhodes-island"]),
  createdAt: z.string().max(64),
  lastModified: z.string().max(64),
  sheet: z.record(z.unknown()).refine(sheet => typeof sheet.name === "string" && Array.isArray(sheet.cards)),
})
export const cloudSnapshotSchema = z.object({
  version: z.literal(1),
  characters: z.array(cloudCharacterSchema).max(60),
}).superRefine((snapshot, ctx) => {
  const ids = new Set<string>()
  for (const item of snapshot.characters) {
    if (ids.has(item.id) || item.sheet.ruleSetId !== item.ruleSetId) {
      ctx.addIssue({ code: "custom", message: "角色 ID 或规则无效" })
    }
    ids.add(item.id)
  }
  for (const rule of ["daggerheart", "rhodes-island"]) {
    if (snapshot.characters.filter(item => item.ruleSetId === rule).length > CLOUD_CHARACTER_LIMIT) {
      ctx.addIssue({ code: "custom", message: "每套规则最多同步 30 张角色卡" })
    }
  }
})
export interface CloudCharacter {
  id: string
  originId: string
  saveName: string
  ruleSetId: "daggerheart" | "rhodes-island"
  createdAt: string
  lastModified: string
  sheet: SheetData
}
export interface CloudSnapshot { version: 1; characters: CloudCharacter[] }
export interface CloudRecord { revision: string; snapshot: CloudSnapshot | null }
export type Resolution = "local" | "cloud" | "union"

// JSON member order, archive timestamps and selection preferences are not edits.
export function stableJSON(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(stableJSON).join(",") + "]"
  if (value && typeof value === "object") return "{" + Object.keys(value).sort()
    .filter(key => (value as Record<string, unknown>)[key] !== undefined)
    .map(key => JSON.stringify(key) + ":" + stableJSON((value as Record<string, unknown>)[key])).join(",") + "}"
  return JSON.stringify(value) ?? "null"
}
export function characterContent(item: CloudCharacter) {
  return stableJSON([item.originId, item.ruleSetId, item.saveName, item.sheet])
}
export function snapshotContent(snapshot: CloudSnapshot) {
  return stableJSON(snapshot.characters.map(characterContent).sort())
}
export function unionSnapshots(local: CloudSnapshot, cloud: CloudSnapshot): CloudSnapshot {
  const characters = [...local.characters]
  const contents = new Set(characters.map(characterContent))
  const ids = new Set(characters.map(item => item.id))
  for (const item of cloud.characters) {
    const content = characterContent(item)
    if (contents.has(content)) continue
    const id = ids.has(item.id) ? crypto.randomUUID() : item.id
    characters.push({ ...item, id })
    ids.add(id)
    contents.add(content)
  }
  return { version: 1, characters }
}
export function unionCounts(snapshot: CloudSnapshot) {
  return {
    daggerheart: snapshot.characters.filter(item => item.ruleSetId === "daggerheart").length,
    "rhodes-island": snapshot.characters.filter(item => item.ruleSetId === "rhodes-island").length,
  }
}
export function canUseUnion(snapshot: CloudSnapshot) {
  return Object.values(unionCounts(snapshot)).every(count => count <= CLOUD_CHARACTER_LIMIT)
}
