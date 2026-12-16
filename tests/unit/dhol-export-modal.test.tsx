import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DholExportModal } from '@/components/modals/dhol-export-modal'
import { BottomDock } from '@/components/layout/bottom-dock'
import { createDefaultSheetData } from '@/lib/default-sheet-data'
import { rhodesIslandCatalog } from '@/data/rhodes-island'
import type { SheetData } from '@/lib/sheet-data'
import * as dholClient from '@/lib/dhol-client'

describe('DholExportModal', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('shows the room code, character name, and modal title', () => {
    render(<DholExportModal archiveId="test-save" isOpen onClose={() => {}} sheetData={{ ...createDefaultSheetData('daggerheart'), name: '阿岚' }} />)
    expect(screen.getByText('发送到匕首港')).toBeInTheDocument()
    expect(screen.getByText('阿岚')).toBeInTheDocument()
    expect(screen.getByText(/同名.*覆盖.*生命.*压力.*希望.*护甲.*金币/)).toBeInTheDocument()
    expect(screen.getByLabelText('房间码')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '自定义服务器地址' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('桌面房间服务器地址')).not.toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveClass('rounded-none', 'sm:rounded-none')
    expect(screen.getByLabelText('房间码')).toHaveClass('rounded-none')
    expect(screen.getByRole('button', { name: '关闭' })).toHaveClass('rounded-none')
    expect(screen.getByRole('button', { name: '发送' })).toHaveClass('rounded-none')
  })

  it('treats malformed 2xx data as failure without saving or rotating the retry ID', async () => {
    const user = userEvent.setup()
    const originalFetch = globalThis.fetch
    globalThis.fetch = vi.fn()
      .mockResolvedValue(Response.json({ ok: true, action: 'created' }))
    try {
      render(<DholExportModal archiveId="test-save" isOpen onClose={() => {}} sheetData={{ ...createDefaultSheetData('daggerheart'), name: '阿岚' }} />)
      await user.type(screen.getByLabelText('房间码'), 'ABC123')
      await user.click(screen.getByRole('button', { name: '发送' }))
      expect(await screen.findByText(/响应异常/)).toBeInTheDocument()
      expect(localStorage.getItem('dhol_last_room_code:test-save')).toBeNull()
      await user.click(screen.getByRole('button', { name: '发送' }))
      await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(2))
      const firstHeaders = vi.mocked(globalThis.fetch).mock.calls[0][1]?.headers as Record<string, string>
      const retryHeaders = vi.mocked(globalThis.fetch).mock.calls[1][1]?.headers as Record<string, string>
      expect(retryHeaders['Idempotency-Key']).toBe(firstHeaders['Idempotency-Key'])
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it.each(['daggerheart', 'rhodes-island'] as const)('opens from the %s export menu without replacing other destinations', async ruleSetId => {
    const user = userEvent.setup()
    const openDhol = vi.fn()
    render(
      <BottomDock
        mode="main"
        ruleSetId={ruleSetId}
        isMobile={false}
        isCardDrawerOpen={false}
        characterCount={1}
        onToggleCardDrawer={() => {}}
        onToggleGuide={() => {}}
        onPrintAll={() => {}}
        onOpenDholExport={openDhol}
        onQuickExportJSON={() => {}}
        onQuickExportPDF={() => {}}
        onQuickExportHTML={() => {}}
        onOpenCharacterManagement={() => {}}
        onQuickCreateArchive={() => {}}
        onQuickImportFromJSON={() => {}}
        onQuickImportFromHTML={() => {}}
      />,
    )
    await user.click(screen.getByTestId('export-menu-trigger'))
    await screen.findByText('导出 JSON')
    expect(screen.queryByText('导出到骰子')).not.toBeInTheDocument()
    if (ruleSetId === 'rhodes-island') {
      expect(screen.queryByTestId('export-dhol-item')).not.toBeInTheDocument()
      expect(screen.getByText('发送到 ZOOT')).toBeInTheDocument()
      return
    }
    expect(screen.queryByText('发送到 ZOOT')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('export-dhol-item'))
    expect(openDhol).toHaveBeenCalledTimes(1)
  })

  it('keeps the same idempotency ID and form after a network failure, then rotates it after success', async () => {
    const user = userEvent.setup()
    const send = vi.spyOn(dholClient, 'sendCharacterToDhol')
      .mockRejectedValueOnce(new Error('无法连接到桌面房间'))
      .mockResolvedValueOnce({ ok: true, action: 'updated', name: '阿岚', generation: 8, seq: 8 })
      .mockResolvedValueOnce({ ok: true, action: 'updated', name: '阿岚', generation: 9, seq: 9 })

    render(<DholExportModal archiveId="test-save" isOpen onClose={() => {}} sheetData={{ ...createDefaultSheetData('daggerheart'), name: '阿岚' }} />)
    await user.type(screen.getByLabelText('房间码'), 'abc123')
    await user.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('无法连接到桌面房间')).toBeInTheDocument()
    expect(screen.getByLabelText('房间码')).toHaveValue('ABC123')
    expect(localStorage.getItem('dhol_last_room_code:test-save')).toBeNull()

    await user.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('已覆盖：阿岚')).toBeInTheDocument()
    expect(localStorage.getItem('dhol_last_room_code:test-save')).toBe('ABC123')
    expect(send.mock.calls[1][0].baseUrl).toBe(dholClient.DEFAULT_DHOL_BASE_URL)
    expect(send.mock.calls[1][0].idempotencyKey).toBe(send.mock.calls[0][0].idempotencyKey)

    await user.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(3))
    expect(send.mock.calls[2][0].idempotencyKey).not.toBe(send.mock.calls[1][0].idempotencyKey)
  })

  it('disables duplicate clicks during an in-flight send', async () => {
    const user = userEvent.setup()
    let finish!: (value: dholClient.DholSendResult) => void
    const pending = new Promise<dholClient.DholSendResult>(resolve => { finish = resolve })
    const send = vi.spyOn(dholClient, 'sendCharacterToDhol').mockReturnValueOnce(pending)
    render(<DholExportModal archiveId="test-save" isOpen onClose={() => {}} sheetData={{ ...createDefaultSheetData('daggerheart'), name: '阿岚' }} />)
    await user.type(screen.getByLabelText('房间码'), 'ABC123')
    const button = screen.getByRole('button', { name: '发送' })
    await user.click(button)
    expect(screen.getByRole('button', { name: '发送中...' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '发送中...' }))
    expect(send).toHaveBeenCalledTimes(1)
    finish({ ok: true, action: 'created', name: '阿岚', generation: 1, seq: 1 })
    expect(await screen.findByText('已新增：阿岚')).toBeInTheDocument()
  })

  it.each(['daggerheart', 'rhodes-island'] as const)('prepares the %s sheet, including a custom card, before sending', async ruleSetId => {
    const user = userEvent.setup()
    const send = vi.spyOn(dholClient, 'sendCharacterToDhol').mockResolvedValueOnce({ ok: true, action: 'created', name: '角色', generation: 1, seq: 1 })
    const sheet = {
      ...createDefaultSheetData(ruleSetId),
      name: '角色',
      cards: [{ id: 'custom', name: '自定义领域卡', description: '只读结果应保留' }] as unknown as SheetData['cards'],
      ...(ruleSetId === 'rhodes-island' ? {
        ancestry1Ref: { id: rhodesIslandCatalog.ancestries[0].id, name: rhodesIslandCatalog.ancestries[0].name },
        ancestryExperience: [''],
        ancestryExperienceValues: [''],
      } : {}),
    }
    render(<DholExportModal archiveId="test-save" isOpen onClose={() => {}} sheetData={sheet} />)
    await user.type(screen.getByLabelText('房间码'), 'ABC123')
    await user.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(send).toHaveBeenCalled())
    expect(send.mock.calls[0][0].sheetData.cards).toEqual(sheet.cards)
    expect(send.mock.calls[0][0].sheetData.ruleSetId).toBe(ruleSetId)
    if (ruleSetId === 'rhodes-island') {
      const recommendation = rhodesIslandCatalog.ancestries[0].recommendedExperiences[0]
      expect(send.mock.calls[0][0].sheetData.ancestryExperience).toEqual([recommendation.name])
      expect(send.mock.calls[0][0].sheetData.ancestryExperienceValues).toEqual([String(recommendation.value)])
    }
  })

  it('sends the single marked spellcastTrait without showing the multi-star selector', async () => {
    const user = userEvent.setup()
    const send = vi.spyOn(dholClient, 'sendCharacterToDhol').mockResolvedValueOnce({
      ok: true, action: 'created', name: '吟游诗人', generation: 1, seq: 1,
    })
    const base = createDefaultSheetData('daggerheart')
    const sheet: SheetData = {
      ...base,
      name: '吟游诗人',
      presence: { checked: false, value: '', ...base.presence, spellcasting: true },
    }

    render(<DholExportModal archiveId="test-save" isOpen onClose={() => {}} sheetData={sheet} />)
    expect(screen.queryByRole('group', { name: '本次投递的施法属性' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('房间码'), 'ABC123')
    await user.click(screen.getByRole('button', { name: '发送' }))

    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(send.mock.calls[0][0].spellcastTrait).toBe('presence')
  })

  it('lets the player pick a spellcastTrait when multiple attributes are marked without mutating the sheet', async () => {
    const user = userEvent.setup()
    const send = vi.spyOn(dholClient, 'sendCharacterToDhol')
      .mockRejectedValueOnce(new Error('暂时失败'))
      .mockResolvedValueOnce({ ok: true, action: 'updated', name: '多星术士', generation: 2, seq: 2 })
    const base = createDefaultSheetData('daggerheart')
    const sheet: SheetData = {
      ...base,
      name: '多星术士',
      instinct: { checked: false, value: '', ...base.instinct, spellcasting: true },
      knowledge: { checked: false, value: '', ...base.knowledge, spellcasting: true },
    }

    render(<DholExportModal archiveId="test-save" isOpen onClose={() => {}} sheetData={sheet} />)
    expect(screen.getByRole('group', { name: '本次投递的施法属性' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '本能' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: '知识' })).toHaveAttribute('aria-pressed', 'false')

    await user.type(screen.getByLabelText('房间码'), 'ABC123')
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '本能' }))
    await user.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('暂时失败')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '知识' }))
    await user.click(screen.getByRole('button', { name: '发送' }))
    expect(await screen.findByText('已覆盖：多星术士')).toBeInTheDocument()

    expect(send.mock.calls[0][0].spellcastTrait).toBe('instinct')
    expect(send.mock.calls[1][0].spellcastTrait).toBe('knowledge')
    expect(send.mock.calls[1][0].idempotencyKey).not.toBe(send.mock.calls[0][0].idempotencyKey)
    expect(sheet.instinct?.spellcasting).toBe(true)
    expect(sheet.knowledge?.spellcasting).toBe(true)
  })
  it('cancels without sending or inheriting the global or another archive room',async()=>{
    const user=userEvent.setup()
    const send=vi.spyOn(dholClient,'sendCharacterToDhol')
    const close=vi.fn()
    localStorage.setItem('dhol_last_room_code','OLD123')
    localStorage.setItem('dhol_last_room_code:a','ABC123')
    const sheet=createDefaultSheetData()
    sheet.instinct!.spellcasting=true
    sheet.knowledge!.spellcasting=true
    const modal=(id:string)=><DholExportModal archiveId={id} isOpen onClose={close} sheetData={sheet}/>
    const {rerender}=render(modal('a'))
    expect(screen.getByLabelText('房间码')).toHaveValue('ABC123')
    rerender(modal('b'))
    expect(screen.getByLabelText('房间码')).toHaveValue('')
    await user.click(screen.getByRole('button',{name:'关闭'}))
    expect(close).toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })
  it('keys a failed retry by destination and visible payload, ignoring private edits', async () => {
    const user=userEvent.setup()
    const send=vi.spyOn(dholClient,'sendCharacterToDhol').mockRejectedValue(new Error('未送达'))
    const base=createDefaultSheetData()
    const modal=(name:string,characterImage:string)=><DholExportModal archiveId="a" isOpen onClose={()=>{}} sheetData={{...base,name,characterImage}}/>
    const {rerender}=render(modal('甲','old'))
    const room=screen.getByLabelText('房间码')
    const submit=async()=>{await user.click(screen.getByRole('button',{name:'发送'}));await screen.findByText('未送达')}
    await user.type(room,'abc123')
    await submit()
    rerender(modal('甲','new'))
    await submit()
    rerender(modal('乙','new'))
    await submit()
    await user.clear(room)
    await user.type(room,'def456')
    await submit()
    const ids=send.mock.calls.map(([options])=>options.idempotencyKey)
    expect(ids[0]).toEqual(ids[1])
    expect(new Set(ids).size).toBe(3)
    expect(localStorage.getItem('dhol_last_room_code:a')).toBeNull()
  })
})
