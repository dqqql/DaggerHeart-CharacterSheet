'use client'

import { useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getRuleSetModule } from '@/lib/rulesets/registry'
import type { SheetData } from '@/lib/sheet-data'
import {
  DEFAULT_DHOL_BASE_URL,
  DHOL_ROOM_CODE_LENGTH,
  DHOL_SPELLCAST_TRAIT_LABELS,
  getMarkedSpellcastTraits,
  normalizeDholRoomCode,
  resolveDholSpellcastTrait,
  sendCharacterToDhol,
  serializeDholDelivery,
  type DholSpellcastTrait,
} from '@/lib/dhol-client'

const STORAGE_KEY_ROOM_CODE = 'dhol_last_room_code'

export interface DholExportModalProps {
  isOpen: boolean
  onClose: () => void
  archiveId: string | null
  sheetData: SheetData
}

export function DholExportModal({ isOpen, onClose, sheetData, archiveId }: DholExportModalProps) {
  const roomKey = archiveId ? STORAGE_KEY_ROOM_CODE + ":" + archiveId : null
  const [roomCode, setRoomCode] = useState('')
  const [selectedSpellcastTrait, setSelectedSpellcastTrait] = useState<DholSpellcastTrait | null>(null)
  const [isSending, setIsSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const retryId = useRef<{ id: string; fingerprint: string } | null>(null)
  const markedSpellcastTraits = getMarkedSpellcastTraits(sheetData)
  const markedTraitsKey = markedSpellcastTraits.join(',')

  useEffect(() => {
    if (!isOpen) return
    setError(null)
    setResult(null)
    setIsSending(false)
    setSelectedSpellcastTrait(null)
    retryId.current = null
    try {
      setRoomCode((roomKey && localStorage.getItem(roomKey)) ?? '')
    } catch { setRoomCode('') }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, roomKey, markedTraitsKey])

  const characterName = sheetData.name?.trim() || ''
  const normalizedCode = normalizeDholRoomCode(roomCode)
  const canSend = normalizedCode.length === DHOL_ROOM_CODE_LENGTH && !!characterName && (markedSpellcastTraits.length <= 1 || !!selectedSpellcastTrait)

  const handleSend = async () => {
    if (isSending || !canSend) return
    try {
      const prepared = getRuleSetModule(sheetData.ruleSetId).prepareForExport(sheetData)
      const effectiveSpellcastTrait = markedSpellcastTraits.length > 1
        ? selectedSpellcastTrait
        : resolveDholSpellcastTrait(prepared)
      const fingerprint = normalizedCode + serializeDholDelivery(prepared, effectiveSpellcastTrait)
      const requestId = retryId.current?.fingerprint === fingerprint ? retryId.current.id : crypto.randomUUID()
      retryId.current = { id: requestId, fingerprint }
      setIsSending(true)
      setError(null)
      setResult(null)
      const response = await sendCharacterToDhol({
        baseUrl: DEFAULT_DHOL_BASE_URL,
        roomCode: normalizedCode,
        idempotencyKey: requestId,
        sheetData: prepared,
        spellcastTrait: effectiveSpellcastTrait,
      })
      try {
        if (roomKey) localStorage.setItem(roomKey, normalizedCode)
      } catch {
        // Delivery succeeded even if browser storage is unavailable.
      }
      setResult(`${response.action === 'created' ? '已新增' : '已覆盖'}：${response.name}`)
      retryId.current = null
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '角色投递失败')
    } finally {
      setIsSending(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && !isSending && onClose()}>
      <DialogContent className="max-w-md rounded-none sm:rounded-none" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <Send className="h-5 w-5 text-primary" />
            发送到匕首港
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="border border-primary/30 bg-primary/10 p-2.5 text-sm">
            当前角色：<strong>{characterName || '（未命名角色）'}</strong>
          </div>

          <p className="text-sm text-muted-foreground">同名角色会被完整覆盖，包括生命、压力、希望、护甲消耗和金币。</p>
          <div className="space-y-2">
            <Label htmlFor="dhol-room-code">房间码</Label>
            <Input
              id="dhol-room-code"
              value={roomCode}
              onChange={event => {
                setRoomCode(normalizeDholRoomCode(event.target.value).slice(0, DHOL_ROOM_CODE_LENGTH))
                setError(null)
                setResult(null)
              }}
              placeholder="例如 ABC123"
              autoFocus
              disabled={isSending}
              maxLength={DHOL_ROOM_CODE_LENGTH}
              className="h-11 rounded-none text-center font-mono text-base uppercase tracking-widest"
            />
          </div>

          {markedSpellcastTraits.length > 1 && (
            <div className="space-y-2">
              <Label>本次投递的施法属性</Label>
              <p className="text-xs text-muted-foreground">
                当前勾选了多个施法属性，请选择本次发往匕首港使用的施法属性（不会改动本地角色卡）。
              </p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="本次投递的施法属性">
                {markedSpellcastTraits.map(trait => (
                  <Button
                    key={trait}
                    type="button"
                    size="sm"
                    variant={selectedSpellcastTrait === trait ? 'default' : 'outline'}
                    aria-pressed={selectedSpellcastTrait === trait}
                    disabled={isSending}
                    className="rounded-none"
                    onClick={() => {
                      setSelectedSpellcastTrait(trait)
                      setError(null)
                      setResult(null)
                    }}
                  >
                    {DHOL_SPELLCAST_TRAIT_LABELS[trait]}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {result && (
            <div role="status" className="flex items-center gap-2 border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{result}</span>
            </div>
          )}

        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSending} className="rounded-none">关闭</Button>
          <Button type="button" onClick={() => void handleSend()} disabled={isSending || !canSend} className="gap-1.5 rounded-none">
            {isSending ? <><Loader2 className="h-4 w-4 animate-spin" />发送中...</> : <><Send className="h-4 w-4" />发送</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
