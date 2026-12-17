"use client"
import { useState } from "react"
import { createPortal } from "react-dom"
import { useSaveState, reportFailure, trackSave } from "@/character/storage/save-state"
import { assertImagesSaved, flushImageWrites } from "@/character/storage/images"
import { flushPendingSheetSaves } from "@/lib/sheet-auto-save-bridge"
import { CHARACTER_DATA_PREFIX, saveEditedCharacterById } from "@/lib/multi-character-storage"
import { useSheetStore } from "@/lib/sheet-store"
import { exportCharacterDataForMultiCharacter } from "@/lib/storage"

export function SaveStatus({ id, onRecover }: { id: string | null; onRecover: (copy: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  async function recover(copy: boolean) {
    if (!copy && !window.confirm("重新载入会丢弃本页尚未保存的修改。如果存档已删除，将打开最近使用的存档。确定继续吗？")) return
    setBusy(true)
    try { await onRecover(copy) } finally { setBusy(false) }
  }
  const { status, message } = useSaveState()
  function retry() {
    if (!id) return
    try {
      flushPendingSheetSaves()
      saveEditedCharacterById(id, useSheetStore.getState().sheetData)
      trackSave(flushImageWrites(), () => assertImagesSaved(CHARACTER_DATA_PREFIX + id))
    } catch (error) { reportFailure(error) }
  }
  if (status === "failed" || status === "conflict") return createPortal(<div role="alert" className="fixed inset-x-3 bottom-20 z-[60] mx-auto flex max-w-lg flex-wrap gap-3 rounded-lg border border-red-300 bg-white p-3 text-sm text-red-800 shadow-lg print:hidden">
    {message}
    {status === "conflict" ? <>
      <button disabled={busy} onClick={() => recover(true)} className="underline">另存为新档</button>
      <button disabled={busy} onClick={() => recover(false)} className="underline">重新载入</button>
    </> : <button onClick={retry} className="underline">重试保存</button>}
    <button onClick={() => exportCharacterDataForMultiCharacter(useSheetStore.getState().sheetData)} className="underline">紧急导出 JSON</button>
  </div>, document.body)
  return <span role="status" className="whitespace-nowrap text-xs text-slate-500 print:hidden">{status === "saving" ? "保存中…" : "已保存"}</span>
}
