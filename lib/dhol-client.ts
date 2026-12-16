import type { SheetData } from '@/lib/sheet-data'
import { buildDholDesktopView } from '@/lib/dhol-desktop-view'

import { DHOL_SPELLCAST_TRAITS, legacySpellcastTrait, type DholSpellcastTrait } from './spellcast-trait'
export const DEFAULT_DHOL_BASE_URL = process.env.NEXT_PUBLIC_DHOL_URL || 'https://screenol.pages.dev'
export const DHOL_ROOM_CODE_LENGTH = 6
export { DHOL_SPELLCAST_TRAITS, DHOL_SPELLCAST_TRAIT_LABELS, type DholSpellcastTrait } from './spellcast-trait'

export function getMarkedSpellcastTraits(sheetData: SheetData): DholSpellcastTrait[] {
  return DHOL_SPELLCAST_TRAITS.filter((trait) => Boolean(sheetData[trait]?.spellcasting))
}

export function resolveDholSpellcastTrait(
  sheetData: SheetData,
  selectedTrait?: DholSpellcastTrait | null,
): DholSpellcastTrait | null {
  const marked = getMarkedSpellcastTraits(sheetData)
  if (marked.length > 1) {
    if (!selectedTrait || !marked.includes(selectedTrait)) throw new Error('请选择本次施法属性')
    return selectedTrait
  }
  if (marked.length === 1) return marked[0]
  return legacySpellcastTrait(sheetData)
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
    case 'ROOM_NOT_FOUND':
      return '房间不存在，请检查房间码'
    case 'ROOM_EXPIRED':
      return '房间已过期，请向主持人获取新房间码'
    case 'INVALID_CHARACTER':
      return '角色数据无效，请检查角色名和资源栏'
    case 'UNSUPPORTED_SCHEMA':
      return '角色数据版本不受支持，请刷新建卡器后重试'
    case 'PAYLOAD_TOO_LARGE':
      return '角色数据过大，请检查角色正文长度'
    case 'RATE_LIMITED':
      return '投递请求过于频繁，请稍候重试'
    case 'PERSISTENCE_FAILED':
      return '房间保存失败，请使用同一表单重试'
    case 'ORIGIN_NOT_ALLOWED':
      return '当前建卡器地址未被桌面房间允许'
    default:
      return '桌面房间拒绝了角色投递'
  }
}

function isDholSendResult(value: unknown): value is DholSendResult {
  if (!value || typeof value !== 'object') return false
  const result = value as Record<string, unknown>
  return (
    result.ok === true &&
    (result.action === 'created' || result.action === 'updated') &&
    typeof result.name === 'string' &&
    result.name.trim().length > 0 &&
    typeof result.generation === 'number' &&
    Number.isFinite(result.generation) &&
    Number.isInteger(result.generation) &&
    result.generation >= 0 &&
    typeof result.seq === 'number' &&
    Number.isFinite(result.seq) &&
    Number.isInteger(result.seq) &&
    result.seq >= 0
  )
}

// Project only display values. Imported extensions, editor history and image
// references can also occur inside cards, story entries and equipment records.
function fields(source: unknown, keys: readonly string[]) {
  const result: Record<string, string | number | boolean> = {}
  if (!source || typeof source !== 'object') return result
  for (const key of keys) {
    const value = (source as Record<string, unknown>)[key]
    if (typeof value === 'string') {
      result[key] = value.replace(/(?:data:image\/[\w.+-]+;base64,[a-z0-9+/=]+|(?:blob:|file:\/\/)[^\s)]+)/gi, '')
    } else if (typeof value === 'boolean' || typeof value === 'number') result[key] = value
  }
  return result
}

function publicCard(card: SheetData['cards'][number]) {
  const info = fields(card, [
    'id',
    'name',
    'type',
    'class',
    'level',
    'description',
    'hint',
    'headerDisplay',
    '等级',
    'recallCost',
    'recall',
    '回想',
    '召回',
    '回想费用',
    '召回费用',
  ])
  const display = fields(card.cardSelectDisplay, ['item1', 'item2', 'item3', 'item4'])
  const cost =
    info.recallCost ??
    info.recall ??
    info.回想 ??
    info.召回 ??
    info.回想费用 ??
    info.召回费用 ??
    String(display.item3).match(/^RC\.\s*(\d+)$/i)?.[1]
  return {
    ...info,
    recallCost: cost != null && /^\d+$/.test(String(cost)) ? Number(cost) : undefined,
    cardSelectDisplay: display,
    professionSpecial: card.professionSpecial && fields(card.professionSpecial, ['起始生命', '起始闪避', '希望特性']),
    variantSpecial: card.variantSpecial && fields(card.variantSpecial, ['realType', 'subCategory']),
  }
}

function values(items: unknown) {
  if (!Array.isArray(items)) return undefined
  return items.map((item) => fields({ item }, ['item']).item ?? '')
}

export function serializeDholDelivery(data: SheetData, selected?: DholSpellcastTrait | null) {
  const story = data.professionStory
  const rows = (entries: unknown) =>
    Array.isArray(entries) ? entries.map((entry) => fields(entry, ['question', 'answer'])) : []
  const cards = (items: SheetData['cards']) => items.filter((card) => card?.name?.trim()).map(publicCard)
  const arrays = [
    'hp',
    'stress',
    'armorBoxes',
    'gold',
    'experience',
    'experienceValues',
    'ancestryExperience',
    'ancestryExperienceValues',
    'inventory',
    'companionStress',
    'companionExperience',
    'companionExperienceValue',
  ] as const
  const refs = ['ancestry1Ref', 'ancestry2Ref', 'subclassRef', 'communityRef', 'professionRef'] as const
  const training = [
    'intelligent',
    'radiantInDarkness',
    'creatureComfort',
    'armored',
    'vicious',
    'resilient',
    'bonded',
    'aware',
  ] as const
  const sheet = {
    ...fields(data, [
      'ruleSetId',
      'level',
      'profession',
      'community',
      'ancestry1',
      'ancestry2',
      'mixedAncestryEnabled',
      'subclass',
      'characterBackground',
      'characterAppearance',
      'characterMotivation',
      'hope',
      'hopeMax',
      'evasion',
      'armorValue',
      'minorThreshold',
      'majorThreshold',
      'hpMax',
      'stressMax',
      'armorMax',
      'armorName',
      'armorThreshold',
      'armorBaseScore',
      'armorFeature',
      'companionName',
      'companionDescription',
      'companionWeapon',
      'companionRange',
      'companionEvasion',
      'companionStressMax',
      ...['primaryWeapon', 'secondaryWeapon', 'inventoryWeapon1', 'inventoryWeapon2'].flatMap((prefix) =>
        ['Name', 'Trait', 'Damage', 'Feature', 'Primary', 'Secondary'].map((suffix) => prefix + suffix),
      ),
    ]),
    name: data.name.trim(),
    proficiency: typeof data.proficiency === 'number' ? data.proficiency : values(data.proficiency),
    ...Object.fromEntries(arrays.map((key) => [key, values(data[key])])),
    ...Object.fromEntries(refs.map((key) => [key, data[key] && fields(data[key], ['id', 'name'])])),
    ...Object.fromEntries(
      DHOL_SPELLCAST_TRAITS.map((key) => [key, fields(data[key], ['value', 'checked', 'spellcasting'])]),
    ),
    professionStory: story && {
      ...fields(story, ['backgroundMode', 'connectionsMode']),
      background: rows(story.background),
      connections: rows(story.connections),
    },
    trainingOptions: Object.fromEntries(training.map((key) => [key, values(data.trainingOptions?.[key])])),
    cards: cards(data.cards),
    inventory_cards: cards(data.inventory_cards ?? []),
    spellcastTrait: resolveDholSpellcastTrait(data, selected),
    desktopView: buildDholDesktopView(data),
  }
  const json = JSON.stringify(sheet)
  const body = '{"schemaVersion":2,"sheet":' + json + '}'
  const encoder = new TextEncoder()
  if (encoder.encode(json).byteLength > 512 * 1024) throw new Error('角色数据过大，超过 512 KiB，请精简正文后重试')
  if (encoder.encode(body).byteLength > 544 * 1024) throw new Error('投递请求过大，超过 544 KiB')
  return body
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
  const body = serializeDholDelivery(sheetData, spellcastTrait)
  let response: Response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body,
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`无法连接到桌面房间（${detail}），请检查网络、服务器地址及当前站点是否在允许的来源列表中`)
  }

  let result: unknown
  try {
    result = await response.json()
  } catch {
    if (response.status === 413) throw new Error(errorMessage('PAYLOAD_TOO_LARGE'))
    if (response.status === 429) throw new Error(errorMessage('RATE_LIMITED'))
    if (response.status === 403) throw new Error(errorMessage('ORIGIN_NOT_ALLOWED'))
    throw new Error(`桌面房间响应异常（HTTP ${response.status}）`)
  }
  if (!response.ok) {
    const code = result && typeof result === 'object' && 'code' in result ? result.code : undefined
    throw new Error(errorMessage(code))
  }
  if (!isDholSendResult(result)) throw new Error('桌面房间响应异常（成功响应格式无效）')
  return result
}
