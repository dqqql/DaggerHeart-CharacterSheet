import type { SheetData } from '@/lib/sheet-data'
import { buildDholDesktopView } from '@/lib/dhol-desktop-view'

export const DEFAULT_DHOL_BASE_URL =
  process.env.NEXT_PUBLIC_DHOL_URL || 'https://screenol.pages.dev'
export const DHOL_ROOM_CODE_LENGTH = 6
export const DHOL_SPELLCAST_TRAITS = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'] as const
export type DholSpellcastTrait = typeof DHOL_SPELLCAST_TRAITS[number]
export const DHOL_SPELLCAST_TRAIT_LABELS: Record<DholSpellcastTrait, string> = {
  agility: '敏捷',
  strength: '力量',
  finesse: '灵巧',
  instinct: '本能',
  presence: '风度',
  knowledge: '知识',
}

export function getMarkedSpellcastTraits(sheetData: SheetData): DholSpellcastTrait[] {
  return DHOL_SPELLCAST_TRAITS.filter(trait => Boolean(sheetData[trait]?.spellcasting))
}

export function resolveDholSpellcastTrait(
  sheetData: SheetData,
  selectedTrait?: DholSpellcastTrait | null,
): DholSpellcastTrait | null {
  if (selectedTrait !== undefined) return selectedTrait
  const marked = getMarkedSpellcastTraits(sheetData)
  return marked[0] ?? null
}

export interface DholSendResult {
  ok: true
  action: 'created' | 'updated'
  name: string
  generation: number
  seq: number
}

export interface DholSendOptions {
  baseUrl?: string
  roomCode: string
  idempotencyKey: string
  sheetData: SheetData
  spellcastTrait?: DholSpellcastTrait | null
}

export function normalizeDholRoomCode(code: string): string {
  return code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()
}

function errorMessage(code: unknown): string {
  switch (code) {
    case 'ROOM_NOT_FOUND': return '房间不存在，请检查房间码'
    case 'ROOM_EXPIRED': return '房间已过期，请向主持人获取新房间码'
    case 'INVALID_CHARACTER': return '角色数据无效，请检查角色名和资源栏'
    case 'UNSUPPORTED_SCHEMA': return '角色数据版本不受支持，请刷新建卡器后重试'
    case 'PAYLOAD_TOO_LARGE': return '角色数据过大，请缩小图片或精简内容'
    case 'RATE_LIMITED': return '投递请求过于频繁，请稍候重试'
    case 'PERSISTENCE_FAILED': return '房间保存失败，请使用同一表单重试'
    case 'ORIGIN_NOT_ALLOWED': return '当前建卡器地址未被桌面房间允许'
    default: return '桌面房间拒绝了角色投递'
  }
}

function isDholSendResult(value: unknown): value is DholSendResult {
  if (!value || typeof value !== 'object') return false
  const result = value as Record<string, unknown>
  return result.ok === true &&
    (result.action === 'created' || result.action === 'updated') &&
    typeof result.name === 'string' && result.name.trim().length > 0 &&
    typeof result.generation === 'number' && Number.isFinite(result.generation) && Number.isInteger(result.generation) && result.generation >= 0 &&
    typeof result.seq === 'number' && Number.isFinite(result.seq) && Number.isInteger(result.seq) && result.seq >= 0
}

export async function sendCharacterToDhol({
  baseUrl = DEFAULT_DHOL_BASE_URL,
  roomCode,
  idempotencyKey,
  sheetData,
  spellcastTrait,
}: DholSendOptions): Promise<DholSendResult> {
  const normalizedCode = normalizeDholRoomCode(roomCode)
  if (normalizedCode.length !== DHOL_ROOM_CODE_LENGTH) {
    throw new Error('房间码必须为 6 位英文字母或数字')
  }
  if (!sheetData.name?.trim()) throw new Error('角色名不能为空，请先填写角色名')
  if (!/^[\w-]{1,128}$/.test(idempotencyKey)) throw new Error('投递请求 ID 无效')

  const endpoint = `${baseUrl.trim().replace(/\/+$/, '')}/api/v2/rooms/${normalizedCode}/characters`
  const resolvedSpellcastTrait = resolveDholSpellcastTrait(sheetData, spellcastTrait)
  // Growth receipts and local instance keys only belong in editable backups.
  const { growth, cardImages, inventoryWeapon1Selection, inventoryWeapon2Selection, ...publicSheet } = sheetData
  const withoutInstance = ({ instanceId, originalCard, packageImageKey, officialImageKey, updatedFromLibrary, editedInSheet, ...card }: SheetData["cards"][number]) => card
  let response: Response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        schemaVersion: 2,
        sheet: {
          ...publicSheet,
          cards: sheetData.cards.map(withoutInstance),
          inventory_cards: sheetData.inventory_cards?.map(withoutInstance),
          spellcastTrait: resolvedSpellcastTrait,
          desktopView: buildDholDesktopView(sheetData),
        },
      }),
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`无法连接到桌面房间（${detail}），请检查网络或服务器地址`)
  }

  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new Error(`桌面房间响应异常（HTTP ${response.status}）`)
  }
  if (!response.ok) {
    const code = result && typeof result === 'object' && 'code' in result ? result.code : undefined
    throw new Error(errorMessage(code))
  }
  if (!isDholSendResult(result)) throw new Error('桌面房间响应异常（成功响应格式无效）')
  return result
}
