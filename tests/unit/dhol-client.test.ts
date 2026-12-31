import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDefaultSheetData } from '@/lib/default-sheet-data'
import type { SheetData } from '@/lib/sheet-data'
import {
  getMarkedSpellcastTraits,
  normalizeDholRoomCode,
  resolveDholSpellcastTrait,
  sendCharacterToDhol,
} from '@/lib/dhol-client'
import { validateJSONCharacterData } from '@/lib/character-data-validator'
import { buildDholDesktopView } from '@/lib/dhol-desktop-view'

describe('dhol-client', () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    globalThis.fetch = vi.fn()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it('normalizes the independent six-character room code', () => {
    expect(normalizeDholRoomCode(' ab-c 12! ')).toBe('ABC12')
  })

  it.each(['daggerheart', 'rhodes-island'] as const)('sends the public %s projection to only the Room V2 endpoint', async ruleSetId => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json({
      ok: true,
      action: 'created',
      name: '测试角色',
      generation: 4,
      seq: 4,
    }))
    const sheet = {
      ...createDefaultSheetData(ruleSetId),
      name: '测试角色',
      characterImage: 'data:image/jpeg;base64,AAAA',
      companionImage: 'data:image/png;base64,BBBB',
      avatar: 'data:image/webp;base64,CCCC',
      cards: [{ id: 'custom-domain', name: '自定义领域卡', description: '完整正文' }] as unknown as SheetData['cards'],
    }

    const result = await sendCharacterToDhol({
      baseUrl: 'https://dhol.example/',
      roomCode: 'abc123',
      idempotencyKey: 'send-1',
      sheetData: sheet,
    })

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://dhol.example/api/v2/rooms/ABC123/characters',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': 'send-1',
        },
        body: expect.any(String),
      }),
    )
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body))
    expect(body).toMatchObject({schemaVersion:2,sheet:{ruleSetId,name:sheet.name,cards:sheet.cards,spellcastTrait:null,desktopView:buildDholDesktopView(sheet)}})
    expect(body.sheet).not.toHaveProperty('adventureNotes')
    for (const key of ['characterImage', 'companionImage', 'avatar']) expect(body.sheet).not.toHaveProperty(key)
    expect(JSON.stringify(body)).not.toContain('data:image/')
    expect(sheet.characterImage).toBe('data:image/jpeg;base64,AAAA')
    expect(sheet.companionImage).toBe('data:image/png;base64,BBBB')
    expect(sheet.avatar).toBe('data:image/webp;base64,CCCC')
    expect(result).toEqual({ ok: true, action: 'created', name: '测试角色', generation: 4, seq: 4 })
  })

  it('sends edited text and the currently displayed manual threshold value', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json({ ok: true, action: 'updated', name: '阿岚', generation: 5, seq: 5 }))
    const sheet = {
      ...createDefaultSheetData('daggerheart'), name: '阿岚', minorThresholdManualModifier: '5',
      characterBackground: '发送前刚改的背景', hpMax: 7, stressMax: 7,
    }
    await sendCharacterToDhol({ roomCode: 'ABC123', idempotencyKey: 'changed-1', sheetData: sheet })
    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body))
    expect(body.schemaVersion).toBe(2)
    expect(body.sheet.characterBackground).toBe('发送前刚改的背景')
    expect(body.sheet.desktopView.minorThreshold).toBe(buildDholDesktopView(sheet).minorThreshold)
    expect(body.sheet.desktopView.minorThreshold).not.toBe(sheet.minorThreshold)
    expect(body.sheet.desktopView.hpMax).toBe(7)
    expect(body.sheet.desktopView.stressMax).toBe(7)
  })

  it('rejects non-six-character codes before making a request', async () => {
    await expect(sendCharacterToDhol({
      roomCode: 'ABCDEFGH',
      idempotencyKey: 'send-1',
      sheetData: { ...createDefaultSheetData('daggerheart'), name: '阿岚' },
    })).rejects.toThrow('6 位')
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it.each([
    { ok: true },
    { ok: true, action: 'replaced', name: '阿岚', generation: 1, seq: 1 },
    { ok: true, action: 'created', name: '', generation: 1, seq: 1 },
    { ok: true, action: 'created', name: '阿岚', generation: -1, seq: 1 },
    { ok: true, action: 'updated', name: '阿岚', generation: 1.5, seq: 1 },
    { ok: true, action: 'updated', name: '阿岚', generation: 1, seq: Number.POSITIVE_INFINITY },
  ])('rejects a malformed successful response %#', async payload => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json(payload))
    await expect(sendCharacterToDhol({
      roomCode: 'ABC123',
      idempotencyKey: 'send-1',
      sheetData: { ...createDefaultSheetData('daggerheart'), name: '阿岚' },
    })).rejects.toThrow('响应异常')
  })

  it.each([
    ['ROOM_NOT_FOUND', '房间不存在'],
    ['ROOM_EXPIRED', '房间已过期'],
    ['INVALID_CHARACTER', '角色数据无效'],
    ['UNSUPPORTED_SCHEMA', '版本'],
    ['PAYLOAD_TOO_LARGE', '过大'],
    ['RATE_LIMITED', '频繁'],
    ['PERSISTENCE_FAILED', '保存失败'],
  ])('maps %s to an actionable message', async (code, message) => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json({ code }, { status: 400 }))
    await expect(sendCharacterToDhol({
      roomCode: 'ABC123',
      idempotencyKey: 'send-1',
      sheetData: { ...createDefaultSheetData('daggerheart'), name: '阿岚' },
    })).rejects.toThrow(message)
  })

  it('reports a network failure without changing the caller-owned retry ID', async () => {
    vi.mocked(globalThis.fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(sendCharacterToDhol({
      roomCode: 'ABC123',
      idempotencyKey: 'same-on-retry',
      sheetData: { ...createDefaultSheetData('daggerheart'), name: '阿岚' },
    })).rejects.toThrow('无法连接')
    expect(vi.mocked(globalThis.fetch).mock.calls[0][1]).toMatchObject({
      headers: expect.objectContaining({ 'Idempotency-Key': 'same-on-retry' }),
    })
  })

  it('sends null spellcastTrait when no attribute is marked for spellcasting', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json({
      ok: true, action: 'created', name: '无施法者', generation: 1, seq: 1,
    }))
    const sheet = { ...createDefaultSheetData('daggerheart'), name: '无施法者' }

    await sendCharacterToDhol({ roomCode: 'ABC123', idempotencyKey: 'spell-none', sheetData: sheet })

    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body))
    expect(getMarkedSpellcastTraits(sheet)).toEqual([])
    expect(resolveDholSpellcastTrait(sheet)).toBeNull()
    expect(body.sheet.spellcastTrait).toBeNull()
  })

  it('sends the marked spellcastTrait for a single starred attribute', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json({
      ok: true, action: 'created', name: '法师', generation: 1, seq: 1,
    }))
    const base = createDefaultSheetData('daggerheart')
    const sheet: SheetData = {
      ...base,
      name: '法师',
      knowledge: { checked: false, value: '', ...base.knowledge, spellcasting: true },
    }

    await sendCharacterToDhol({ roomCode: 'ABC123', idempotencyKey: 'spell-single', sheetData: sheet })

    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body))
    expect(body.sheet.spellcastTrait).toBe('knowledge')
  })

  it('prefers the manually marked attribute over subclass card text', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json({
      ok: true, action: 'updated', name: '改星法师', generation: 2, seq: 2,
    }))
    const base = createDefaultSheetData('daggerheart')
    const cards = [...base.cards]
    cards[1] = {
      ...cards[1],
      id: 'sub-wizard',
      name: '知识学派',
      type: 'subclass',
      description: '使用知识进行施法',
      cardSelectDisplay: { item3: '知识' },
    }
    const sheet: SheetData = {
      ...base,
      name: '改星法师',
      cards,
      knowledge: { checked: false, value: '', ...base.knowledge, spellcasting: false },
      presence: { checked: false, value: '', ...base.presence, spellcasting: true },
    }

    await sendCharacterToDhol({ roomCode: 'ABC123', idempotencyKey: 'spell-manual', sheetData: sheet })

    const body = JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body))
    expect(body.sheet.spellcastTrait).toBe('presence')
  })

  it('requires an explicit selection when multiple attributes are marked', async () => {
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(Response.json({ ok: true, action: 'created', name: '双星角色', generation: 1, seq: 1 }))
      .mockResolvedValueOnce(Response.json({ ok: true, action: 'updated', name: '双星角色', generation: 2, seq: 2 }))
    const base = createDefaultSheetData('daggerheart')
    const sheet: SheetData = {
      ...base,
      name: '双星角色',
      presence: { checked: false, value: '', ...base.presence, spellcasting: true },
      knowledge: { checked: false, value: '', ...base.knowledge, spellcasting: true },
    }

    expect(getMarkedSpellcastTraits(sheet)).toEqual(['presence', 'knowledge'])

    await expect(sendCharacterToDhol({ roomCode: 'ABC123', idempotencyKey: 'spell-multi-1', sheetData: sheet })).rejects.toThrow(/选择/)
    await sendCharacterToDhol({
      roomCode: 'ABC123',
      idempotencyKey: 'spell-multi-2',
      sheetData: sheet,
      spellcastTrait: 'knowledge',
    })

    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body)).sheet.spellcastTrait).toBe('knowledge')
  })

  it('sends only public nested fields and current card text and costs', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(Response.json({ok:true,action:'created',name:'阿岚',generation:1,seq:1}))
    const card = {id:'v',name:'星图',type:'variant',class:'群星',description:'修改后',imageUrl:'SECRET',originalCard:{name:'SECRET'},
      variantSpecial:{realType:'星象',hidden:'SECRET'},cardSelectDisplay:{item3:'RC.0',path:'SECRET'}}
    const sheetData = {...createDefaultSheetData(),name:' 阿岚 ',characterImage:'SECRET',companionImage:'SECRET',
      adventureNotes:{backstory:'SECRET'},notebook:'SECRET',roomCode:'SECRET',unknown:'SECRET',
      professionStory:{background:[{question:'何处',answer:'家乡',private:'SECRET'}],connections:[]},
      agility:{value:'1',checked:true,cache:'SECRET'},companionName:'星河',cards:[card],inventory_cards:[{...card,召回:2}]} as unknown as SheetData
    await sendCharacterToDhol({roomCode:'ABC123',idempotencyKey:'p7',sheetData})
    const body=String(vi.mocked(globalThis.fetch).mock.calls[0][1]?.body)
    expect(body).not.toContain('SECRET')
    expect(JSON.parse(body).sheet).toMatchObject({name:'阿岚',companionName:'星河',professionStory:{background:[{answer:'家乡'}]},
      cards:[{description:'修改后',variantSpecial:{realType:'星象'},recallCost:0}],inventory_cards:[{recallCost:2}]})
  })

  it('checks the UTF-8 size before fetch without truncating text',async()=>{
    const sheetData={...createDefaultSheetData(),name:'阿岚',characterBackground:'界'.repeat(175000)}
    await expect(sendCharacterToDhol({roomCode:'ABC123',idempotencyKey:'large',sheetData})).rejects.toThrow(/512 KiB/)
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('only uses subclass hints on legacy sheets without any flags',()=>{
    const sheet=createDefaultSheetData()
    for(const key of ['agility','strength','finesse','instinct','presence','knowledge'] as const) delete sheet[key]?.spellcasting
    sheet.cards[1]={...sheet.cards[1],type:'subclass',cardSelectDisplay:{item3:'风度'}}
    expect(resolveDholSpellcastTrait(sheet)).toBe('presence')
    sheet.cards[1].name='旧子职业'
    sheet.cards[1].id='legacy'
    const imported=validateJSONCharacterData(JSON.stringify(sheet))
    expect(imported.valid).toBe(true)
    expect(resolveDholSpellcastTrait(imported.data!)).toBe('presence')
    sheet.presence={value:'',checked:false,spellcasting:false}
    expect(resolveDholSpellcastTrait(sheet)).toBeNull()
  })
  it('explains browser network and origin blocks when CORS hides the status', async()=>{
    vi.mocked(globalThis.fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(sendCharacterToDhol({roomCode:'ABC123',idempotencyKey:'cors',sheetData:{...createDefaultSheetData(),name:'甲'}})).rejects.toThrow(/来源/)
  })
})
