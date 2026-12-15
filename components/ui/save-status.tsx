"use client"
import { useSaveState, reportFailure, trackSave } from "@/character/storage/save-state"
import { assertImagesSaved, flushImageWrites } from "@/character/storage/images"
import { flushPendingSheetSaves } from "@/lib/sheet-auto-save-bridge"
import { CHARACTER_DATA_PREFIX, saveEditedCharacterById } from "@/lib/multi-character-storage"
import { useSheetStore } from "@/lib/sheet-store"
import { exportCharacterDataForMultiCharacter } from "@/lib/storage"

export function SaveStatus({ id }: { id: string | null }) {
  const { status, message } = useSaveState()
  function retry() {
    if (!id) return
    try {
      flushPendingSheetSaves()
      saveEditedCharacterById(id, useSheetStore.getState().sheetData)
      trackSave(flushImageWrites(), () => assertImagesSaved(CHARACTER_DATA_PREFIX + id))
    } catch (error) { reportFailure(error) }
  }
  if (status === "failed") return <div role="alert" className="fixed inset-x-3 bottom-20 z-[60] mx-auto flex max-w-lg flex-wrap gap-3 rounded-lg border border-red-300 bg-white p-3 text-sm text-red-800 shadow-lg print:hidden">
    {message}
    <button onClick={retry} className="underline">重试保存</button>
    <button onClick={() => exportCharacterDataForMultiCharacter(useSheetStore.getState().sheetData)} className="underline">紧急导出 JSON</button>
  </div>
  return <span role="status" className="whitespace-nowrap text-xs text-slate-500 print:hidden">{status === "saving" ? "保存中…" : "已保存"}</span>
}
