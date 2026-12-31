"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { confirm, promptDialog } from "@/components/ui/confirm-dialog"
import type { CharacterMetadata } from "@/lib/sheet-data"
import { loadCharacterDisplayNameById, MAX_CHARACTERS, TRASH_TTL } from "@/lib/multi-character-storage"
import { MAX_SAVE_NAME } from "@/character/storage/archive-name"
import { CloudAccountPanel } from "@/components/cloud-account-panel"

interface CharacterManagementModalProps {
  isOpen: boolean
  onClose: () => void
  characterList: CharacterMetadata[]
  currentCharacterId: string | null
  onSwitchCharacter: (id: string) => void
  onCreateCharacter: (name: string) => boolean
  onDeleteCharacter: (id: string) => boolean
  onDuplicateCharacter: (id: string, name: string) => boolean | Promise<boolean>
  onRenameCharacter: (id: string, name: string) => boolean
  trash?: (CharacterMetadata & { deletedAt: number })[]
  onManageTrash?: (id: string, permanent?: boolean) => boolean
  onImport?: (format: "JSON" | "HTML") => void
}

export function CharacterManagementModal(props: CharacterManagementModalProps) {
  const { characterList, trash = [], currentCharacterId } = props
  const [deleted, setDeleted] = useState(false)
  const [search, setSearch] = useState("")
  const full = characterList.length >= MAX_CHARACTERS
  const rows = useMemo(() => (deleted ? [...trash] : [...characterList])
    .map(item => ({ ...item, name: loadCharacterDisplayNameById(item.id) || "未命名角色",
      removed: "deletedAt" in item ? Number(item.deletedAt) : null }))
    .sort((a, b) => deleted ? Number(b.removed) - Number(a.removed) : b.lastModified.localeCompare(a.lastModified)),
    [characterList, deleted, trash])
  const matches = rows.filter(item => (item.saveName + " " + item.name).toLowerCase().includes(search.trim().toLowerCase()))

  async function edit(action: "新建" | "重命名" | "复制", item?: CharacterMetadata) {
    const initial = item ? item.saveName + (action === "复制" ? " 副本" : "") : "存档 " + (characterList.length + 1)
    const name = (await promptDialog({ title: action + "存档", label: "存档名称", defaultValue: initial,
      description: "存档名称与角色姓名分开保存，最多 200 个字符。", maxLength: MAX_SAVE_NAME, confirmText: action }))?.trim()
    if (!name) return
    if (!item) props.onCreateCharacter(name)
    else if (action === "复制") await props.onDuplicateCharacter(item.id, name)
    else props.onRenameCharacter(item.id, name)
  }

  async function remove(item: CharacterMetadata) {
    const ok = await confirm({ title: deleted ? "永久删除存档" : "移入回收站",
      description: "“" + item.saveName + "”" + (deleted ? "及其图片将永久删除，无法恢复。" : "将在回收站保留 7 天。"),
      confirmText: deleted ? "永久删除" : "移入回收站", variant: "destructive" })
    if (ok) {
      if (deleted) props.onManageTrash?.(item.id, true)
      else props.onDeleteCharacter(item.id)
    }
  }

  return <Dialog open={props.isOpen} onOpenChange={open => { if (!open) props.onClose() }}>
    <DialogContent className="max-h-[90dvh] max-w-2xl gap-3 overflow-y-auto p-5">
      <DialogTitle>存档管理</DialogTitle>
      <DialogDescription>
        每套规则可保存 {MAX_CHARACTERS} 个角色。回收站保留 7 天，不占名额。旧版 SRD 存档请在
        <a href="https://old.dhsheet.top" target="_blank" rel="noopener noreferrer" className="mx-1 text-blue-700 underline">黑白怀旧版</a>
        打开。
      </DialogDescription>
      <CloudAccountPanel />
      <hr className="my-1 border-0 border-t-2 border-slate-300" />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={deleted ? "outline" : "default"} onClick={() => setDeleted(false)}>最近编辑 · {characterList.length}/{MAX_CHARACTERS}</Button>
        <Button size="sm" variant={deleted ? "default" : "outline"} onClick={() => setDeleted(true)}>回收站 · {trash.length}</Button>
      </div>
      <Input aria-label="搜索存档" placeholder="搜索存档名或角色姓名" value={search} onChange={e => setSearch(e.target.value)} />
      {full && <p className="text-sm text-amber-800">本规则存档已满，请先移出一个存档再新建、复制或恢复。</p>}
      <div className="max-h-[45dvh] space-y-2 overflow-y-auto">
        {!matches.length && <p className="py-8 text-center text-sm text-slate-500">{search ? "未找到匹配的角色" : "回收站为空"}</p>}
        {matches.map(item => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1 basis-44 break-words">
            <strong>{item.saveName}</strong>
            {item.id === currentCharacterId && <span className="ml-2 text-xs text-blue-700">当前</span>}
            <p className="text-sm">角色: {item.name}</p>
            <p className="text-xs text-slate-500">{item.removed != null
              ? new Date(item.removed + TRASH_TTL).toLocaleString() + " 后清除"
              : new Date(item.lastModified).toLocaleString()}</p>
          </div>
          <div className="flex flex-wrap gap-1">
            {deleted ? <Button size="sm" disabled={full} onClick={() => props.onManageTrash?.(item.id)}>恢复</Button> : <>
              {item.id !== currentCharacterId && <Button size="sm" onClick={() => props.onSwitchCharacter(item.id)}>切换</Button>}
              <Button size="sm" variant="outline" onClick={() => edit("重命名", item)}>重命名</Button>
              <Button size="sm" variant="outline" disabled={full} onClick={() => edit("复制", item)}>复制</Button>
            </>}
            <Button size="sm" variant="ghost" className="text-red-700" disabled={!deleted && characterList.length <= 1}
              onClick={() => remove(item)}>{deleted ? "永久删除" : "删除"}</Button>
          </div>
        </div>)}
      </div>
    </DialogContent>
  </Dialog>
}
