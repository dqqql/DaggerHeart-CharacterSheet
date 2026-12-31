"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { RULE_SET_LABELS } from "@/lib/rulesets/metadata"
import { MAX_SAVE_NAME } from "@/character/storage/archive-name"
import { MAX_CHARACTERS } from "@/lib/multi-character-storage"
import type { SheetData, CharacterMetadata } from "@/lib/sheet-data"
import { useSheetStore } from "@/lib/sheet-store"
import { showFadeNotification } from "@/components/ui/fade-notification"

export interface Candidate {
  data: SheetData
  format: "JSON" | "HTML"
  target: CharacterMetadata
  warnings: string[]
}

export function CharacterImport({ candidate, count, onClose, onSave }: {
  candidate: Candidate
  count: number
  onClose: () => void
  onSave: (name: string, data: SheetData, overwrite?: string) => Promise<void>
}) {
  const { data, format, target, warnings } = candidate
  const [overwrite, setOverwrite] = useState(false)
  const [name, setName] = useState((data.name || "未命名角色") + " (" + format + "导入)")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const currentName = useSheetStore(s => s.sheetData.name)
  const full = count >= MAX_CHARACTERS
  const tooLong = name.trim().length > MAX_SAVE_NAME
  async function save() {
    setBusy(true)
    try {
      const saveName = overwrite ? target.saveName : name.trim()
      await onSave(saveName, data, overwrite ? target.id : undefined)
      onClose()
      showFadeNotification({ type: "success", message: format + " 导入成功，已" + (overwrite ? "覆盖" : "创建") + "存档“" + saveName + "”" })
    } catch (e) {
      setError(e instanceof Error ? e.message : "导入失败，请检查浏览器空间")
      setBusy(false)
    }
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto [overflow-wrap:anywhere]">
      <DialogTitle>从 {format} 导入</DialogTitle>
      <DialogDescription>导入角色「{data.name || "未命名角色"}」 · {RULE_SET_LABELS[data.ruleSetId]}。房间码不会保留。</DialogDescription>
      {warnings.map(message => <p className="text-sm text-amber-800" key={message}>{message}</p>)}
      <label><input type="radio" checked={!overwrite} onChange={() => setOverwrite(false)} /> 新建存档</label>
      {!overwrite && <Input aria-label="新存档名称" value={name} onChange={e => setName(e.target.value)} />}
      {!overwrite && tooLong && <p role="alert" className="text-sm text-red-700">存档名最多 {MAX_SAVE_NAME} 个字符，请缩短后重试。</p>}
      {!overwrite && full && <p>已满 {MAX_CHARACTERS} 档，请先腾出位置或选择覆盖。</p>}
      <label><input type="radio" checked={overwrite} onChange={() => setOverwrite(true)} /> 覆盖当前存档</label>
      <p className="break-words text-sm">当前存档「{target.saveName}」 · 角色「{currentName || "未命名角色"}」 · {RULE_SET_LABELS[target.ruleSetId ?? "daggerheart"]}</p>
      {overwrite && <p className="text-red-700">确认后原角色将被替换，无法从回收站恢复。</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={busy} onClick={onClose}>取消</Button>
        <Button variant={overwrite ? "destructive" : "default"} disabled={busy || (!overwrite && (full || tooLong || !name.trim()))}
          onClick={save}>{busy ? "保存中…" : overwrite ? "确认覆盖当前存档" : "创建"}</Button>
      </div>
    </DialogContent>
  </Dialog>
}
