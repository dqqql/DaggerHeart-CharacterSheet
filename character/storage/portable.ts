import type { SheetData } from "@/lib/sheet-data"

// Keep unknown character extensions while excluding local archive and delivery state.
export function portableSheet(data: SheetData): SheetData {
  const result = { ...data, sheetFormat: "dhsheet/10" }
  for (const key of [
    "imageAssets", "archiveMeta", "schemaVersion", "archiveId", "characterId", "saveName",
    "activeCharacterId", "activeCharacterIds", "deletedAt", "trash", "roomCode", "dholRoomCode",
    "zootRoomCode", "dhol_last_room_code", "zoot_last_room_code", "__proto__", "constructor", "prototype",
  ]) {
    Reflect.deleteProperty(result, key)
  }
  return result
}
