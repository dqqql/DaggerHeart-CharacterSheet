"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"

interface CharacterCodeExportModalProps {
  isOpen: boolean
  onClose: () => void
  getCharacterCode: () => string | Promise<string>
}

export function CharacterCodeExportModal({
  isOpen,
  onClose,
  getCharacterCode,
}: CharacterCodeExportModalProps) {
  const [copySuccess, setCopySuccess] = useState(false)

  const [code, setCode] = useState("")
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!isOpen) return
    let active = true
    Promise.resolve().then(getCharacterCode).then(
      (value) => { if (active) { setCode(value); setError(null) } },
      (cause) => { if (active) setError(cause instanceof Error ? cause.message : "角色码生成失败。") },
    )
    return () => { active = false }
  }, [getCharacterCode, isOpen])

  const handleCopy = async () => {
    if (!code) {
      return
    }

    try {
      await navigator.clipboard.writeText(code)
      setCopySuccess(true)
      setTimeout(() => setCopySuccess(false), 2000)
      return
    } catch (cause) {
      console.error("复制角色码失败:", cause)
    }

    const textarea = document.getElementById("character-code-export-textarea") as HTMLTextAreaElement | null
    if (!textarea) {
      return
    }

    textarea.select()
    document.execCommand("copy")
    setCopySuccess(true)
    setTimeout(() => setCopySuccess(false), 2000)
  }

  const handleTextareaClick = (event: React.MouseEvent<HTMLTextAreaElement>) => {
    event.currentTarget.select()
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle data-testid="character-code-modal-title">导出角色码</DialogTitle>
          <DialogDescription>
            生成一个便于复制分享的短码，仅支持内置核心书领域卡。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error}
            </div>
          ) : (
            <>
              <Textarea
                id="character-code-export-textarea"
                value={code}
                readOnly
                onClick={handleTextareaClick}
                className="min-h-[180px] cursor-pointer resize-none font-mono text-sm"
                placeholder="生成的角色码会显示在这里。"
              />

              <div className="flex justify-center">
                <Button
                  data-testid="character-code-copy-button"
                  onClick={handleCopy}
                  variant={copySuccess ? "default" : "outline"}
                >
                  {copySuccess ? "已复制到剪贴板" : "复制角色码"}
                </Button>
              </div>
            </>
          )}

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
            <p className="font-medium text-slate-900">包含的内容</p>
            <p>各项数据、可追踪资源与领域卡。</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
