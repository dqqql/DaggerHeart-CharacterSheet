import { checkSaveName } from "../storage/archive-name"
import { flushImageWrites } from "@/character/storage/images"
import { portableSheet } from "@/character/storage/portable"
import { useSaveState } from "@/character/storage/save-state"
import { flushPendingSheetSaves } from "@/lib/sheet-auto-save-bridge"
import { useSheetStore } from "@/lib/sheet-store"
import { CHARACTER_DATA_PREFIX, CHARACTER_LIST_KEY, getRecentCharacters, loadCharacterById, loadCharacterList } from "@/lib/multi-character-storage"
import { normalizeRuleSetId, RULE_SET_IDS } from "@/lib/sheet-data"
import type { CloudSnapshot } from "./model"
import { textOnlySheet } from "./text-only"

export function localVersion() {
  const list = localStorage.getItem(CHARACTER_LIST_KEY)
  const index = loadCharacterList()
  const records = index.characters.map(item => localStorage.getItem(CHARACTER_DATA_PREFIX + item.id))
  const sheet = useSheetStore.getState().sheetData
  return () => list === localStorage.getItem(CHARACTER_LIST_KEY) &&
    sheet === useSheetStore.getState().sheetData && index.characters.every((item, i) =>
      records[i] === localStorage.getItem(CHARACTER_DATA_PREFIX + item.id))
}

export async function captureLocalSnapshot(): Promise<CloudSnapshot> {
  flushPendingSheetSaves()
  await flushImageWrites()
  if (["failed", "conflict"].includes(useSaveState.getState().status)) {
    throw new Error("请先处理本地存档保存问题，再同步云端")
  }
  const unchanged = localVersion()
  const characters = []
  for (const item of RULE_SET_IDS.flatMap(getRecentCharacters)) {
    checkSaveName(item.saveName)
    const data = loadCharacterById(item.id)
    if (!data) throw new Error("无法读取“" + item.saveName + "”，云同步已暂停")
    const sheet = textOnlySheet(portableSheet(data))
    characters.push({ id: item.id, originId: item.cloudOriginId ?? item.id, saveName: item.saveName,
      ruleSetId: normalizeRuleSetId(item.ruleSetId), createdAt: item.createdAt,
      lastModified: item.lastModified, sheet })
  }
  if (!unchanged()) throw new LocalChanged()
  return { version: 1, characters }
}

export class LocalChanged extends Error {
  constructor() { super("本地角色已变化，请重新核对后选择同步方式") }
}
