import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { extractCharacterDataFromHTML } from '@/lib/html-importer'
import { cleanAndNormalizeData, validateJSONCharacterData } from '@/lib/character-data-validator'
import legacySheet from '../fixtures/legacy-sheet.json'
import { getHTMLContent } from '@/lib/html-exporter'
import { createDefaultSheetData } from '@/lib/default-sheet-data'
import { HeaderSection } from '@/components/character-sheet-sections/header-section'
import { ProfessionTitle } from '@/components/layout/daggerheart-paper'
import CharacterSheetPageTwo from '@/components/character-sheet-page-two'
import { PrintProvider } from '@/contexts/print-context'
import { useSheetStore } from '@/lib/sheet-store'
import type { StandardCard } from '@/card/card-types'

afterEach(() => {
  cleanup()
  document.head.querySelectorAll('[data-export-test-style]').forEach(style => style.remove())
  document.body.querySelectorAll('.print-all-pages').forEach(print => print.remove())
  vi.unstubAllGlobals()
  useSheetStore.setState({ sheetData: createDefaultSheetData() })
})

describe('standalone HTML export layout', () => {
  it('inlines the current static build fallback when page styles are unavailable', async () => {
    const print = document.createElement('main')
    print.className = 'print-all-pages'
    print.innerHTML = '<div class="page-beast-forms"><div class="beast-form-sheet">野兽</div></div>'
    document.body.append(print)
    const css = '.beast-form-sheet{color:rebeccapurple}'
    const request = vi.fn().mockResolvedValue(new Response(css, { headers: { 'Content-Type': 'text/css' } }))
    vi.stubGlobal('fetch', request)
    const sheet = { ...createDefaultSheetData(), ...cleanAndNormalizeData(legacySheet) }
    sheet.cards = createDefaultSheetData().cards
    const custom = { text: '中文 "引号" }; </script> **测试**' }
    Object.assign(sheet, { custom, roomCode: 'PRIVATE_TEST_CODE', archiveId: 'PRIVATE_TEST_ID' })
    const html = await getHTMLContent(sheet)
    expect(html).toContain('href="https://dhsheet.top"')
    const imported = extractCharacterDataFromHTML(html)
    expect(imported.data).toMatchObject({ ...legacySheet, custom })
    expect(html).not.toContain("PRIVATE_TEST_")
    expect(html).not.toContain("}; </script>")
    expect(imported.data?.cards).toEqual(sheet.cards)
    expect(validateJSONCharacterData(JSON.stringify(sheet)).data?.cards).toEqual(sheet.cards)
    expect(request).toHaveBeenCalledWith(expect.stringContaining('/export-styles.css'), { cache: 'no-cache' })
    expect(html).toContain(css)
    expect(html).not.toContain('/export-styles.css')
  })

  it('rejects a malformed first card that is not an empty slot', () => {
    const sheet = createDefaultSheetData()
    sheet.cards[0] = { ...sheet.cards[0], id: 'broken', name: '' }
    expect(validateJSONCharacterData(JSON.stringify(sheet)).valid).toBe(false)
  })

  it('keeps current page selectors and embeds the local Daggerheart font', async () => {
    const style = document.createElement('style')
    style.dataset.exportTestStyle = 'true'
    style.textContent = `
      @font-face { font-family: "Reference Ink"; src: url("./print-templates/form-ink.woff2") format("woff2"); }
      .a4-page[data-dh-page="front"] { border: 3px solid rgb(17, 34, 51); }
      .a4-page[data-dh-page="back"] { color: rgb(17, 34, 51); }
      .beast-form-sheet { border: 2px solid rgb(34, 51, 68); }
      .rhodes-island-shell[data-ri-app="terminal"] { background: rgb(51, 68, 85); }
    `
    document.head.append(style)
    const print = document.createElement('main')
    print.className = 'print-all-pages export-preview-shell--daggerheart'
    print.dataset.ruleset = 'daggerheart'
    print.innerHTML = `
      <div class="page-one"><div class="a4-page" data-dh-page="front"><div class="dh-profession-label">血猎人 - 鲜血&骸骨</div></div></div>
      <div class="page-two"><div class="a4-page" data-dh-page="back">第二页</div></div>
      <div class="page-beast-forms"><div class="beast-form-sheet">野兽形态</div></div>
      <div class="rhodes-island-shell" data-ri-app="terminal" data-dh-ribbon="true">罗德岛</div>
    `
    document.body.append(print)
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Blob(['font-data'], { type: 'font/woff2' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const html = await getHTMLContent(createDefaultSheetData())

    expect(html).toContain('data-dh-page="front"')
    expect(html).toContain('data-dh-page="back"')
    expect(html).toContain('data-ri-app="terminal"')
    expect(html).toContain('data-dh-ribbon="true"')
    expect(html).toContain('data-ruleset="daggerheart"')
    expect(html).toContain('.a4-page[data-dh-page="front"]')
    expect(html).toContain('.beast-form-sheet')
    expect(html).toContain('.print-all-pages .page-beast-forms')
    expect(html).toContain('.print-all-pages .page-iknis')
    expect(html).toContain('data:font/woff2;base64,')
    expect(html).not.toContain('url("./print-templates/form-ink.woff2")')
    expect(html).not.toContain('/* === CSS from')
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('keeps Rhodes Island shell attributes and styles in its own export', async () => {
    const style = document.createElement('style')
    style.dataset.exportTestStyle = 'true'
    style.textContent = '.rhodes-island-shell[data-ri-app="terminal"] { border: 2px solid rgb(51, 68, 85); }'
    document.head.append(style)
    const print = document.createElement('main')
    print.className = 'print-all-pages export-preview-shell--rhodes-island rhodes-island-shell'
    print.dataset.ruleset = 'rhodes-island'
    print.dataset.riApp = 'terminal'
    print.innerHTML = '<div class="page-one">罗德岛</div>'
    document.body.append(print)

    const html = await getHTMLContent(createDefaultSheetData('rhodes-island'))

    expect(html).toContain('data-ruleset="rhodes-island"')
    expect(html).toContain('data-ri-app="terminal"')
    expect(html).toContain('.rhodes-island-shell[data-ri-app="terminal"]')
    expect(html).not.toContain('Reference Ink')
  })
})

describe('Daggerheart profession banner', () => {
  it('renders an expansion name as text and exposes the readable inline editor', () => {
    useSheetStore.setState({
      sheetData: { ...createDefaultSheetData(), professionRef: { id: 'blood-hunter', name: '血猎人 - 鲜血&骸骨' } },
    })
    const noop = () => {}
    const { container } = render(
      <HeaderSection
        onOpenProfessionModal={noop}
        onOpenAncestryModal={noop}
        onOpenCommunityModal={noop}
        onOpenSubclassModal={noop}
        onToggleMixedAncestry={noop}
      />,
    )
    const label = container.querySelector('.dh-profession-label')
    expect(label).toHaveTextContent('血猎人 - 鲜血&骸骨')
    expect(container.querySelector('.dh-profession-choice')).toContainElement(label as HTMLElement)
    fireEvent.click(screen.getByTitle('编辑名称'))
    expect(container.querySelector('.dh-profession-editor')).toHaveValue('血猎人 - 鲜血&骸骨')
  })

  it('keeps the full custom name and domain badges when a profession shares a preset name', () => {
    const card = { id: 'custom-seraph', name: '神使', cardSelectDisplay: { item1: '辉耀', item2: '勇气' } } as StandardCard
    const { container } = render(<ProfessionTitle card={card} name="神使 - 北境  -  辉耀&勇气" />)
    expect(container.querySelector('.dh-profession-art')).toBeNull()
    expect(container.querySelector('.dh-profession-label')).toHaveTextContent('神使 - 北境')
    expect(container.querySelector('.dh-domain-badges')).toHaveTextContent('辉耀勇气')
  })

  it('keeps preset profession artwork in place', () => {
    const preset = { id: 'Seraph', name: '神使', class: '神使' } as StandardCard
    const { container } = render(<ProfessionTitle card={preset} name="神使" />)
    expect(container.querySelector('img.dh-profession-art')?.getAttribute('src')).toMatch(/profession-headers\/seraph\.webp$/)
    expect(container.querySelector('.dh-profession-label')).toBeNull()
  })
})

function PrintPreviewPageTwoHarness() {
  const containerRef = useRef<HTMLDivElement>(null)
  return (
    <PrintProvider containerRef={containerRef} enabled={false}>
      <div ref={containerRef} className="print-all-pages export-preview-shell--daggerheart" data-ruleset="daggerheart">
        <div className="page-two">
          <CharacterSheetPageTwo />
        </div>
      </div>
    </PrintProvider>
  )
}

describe('Daggerheart page two upgrades in print and HTML export', () => {
  it('stays collapsed by default in edit mode and toggles open on click', () => {
    useSheetStore.setState({ sheetData: createDefaultSheetData('daggerheart') })
    const { container } = render(<CharacterSheetPageTwo />)

    const toggle = screen.getByRole('button', { name: /升级选项 · 等级 2–10/ })
    const panel = container.querySelector('[data-dh-upgrades-panel]')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(panel).toHaveAttribute('hidden')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(panel).not.toHaveAttribute('hidden')
  })

  it('renders expanded upgrades and checked boxes in print preview and standalone HTML export', async () => {
    const sheetData = {
      ...createDefaultSheetData('daggerheart'),
      name: '测试冒险者',
      level: '3',
      checkedUpgrades: {
        tier1: {},
        tier2: {},
        tier3: {},
        'tier1-1-0': { 1: true },
        'tier1-5-0': { 5: true },
      },
    }
    useSheetStore.setState({ sheetData })

    const style = document.createElement('style')
    style.dataset.exportTestStyle = 'true'
    style.textContent = `
      @font-face { font-family: "Reference Ink"; src: url("./print-templates/form-ink.woff2") format("woff2"); }
      .a4-page[data-dh-page="back"] { color: rgb(17, 34, 51); }
    `
    document.head.append(style)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Blob(['font-data'], { type: 'font/woff2' }), { status: 200 })))

    const { container } = render(<PrintPreviewPageTwoHarness />)

    expect(container.querySelector('.dh-upgrades')).toBeNull()
    const panel = container.querySelector('[data-dh-upgrades-panel]')
    expect(panel).not.toBeNull()
    expect(panel).not.toHaveAttribute('hidden')
    expect(panel).toHaveTextContent('位阶2 等级 2-4')
    expect(panel).toHaveTextContent('位阶3 等级 5-7')
    expect(panel).toHaveTextContent('位阶4 等级 8-10')
    expect(container.querySelector('[data-testid="checkbox-tier1-1-0"]')).toHaveAttribute('aria-pressed', 'true')
    expect(container.querySelector('[data-testid="checkbox-tier1-5-0"]')).toHaveAttribute('aria-pressed', 'true')

    const html = await getHTMLContent(sheetData)
    expect(html).toContain('data-dh-upgrades-panel="true"')
    expect(html).not.toContain('data-dh-upgrades-panel="true" hidden')
    expect(html).not.toContain('class="dh-upgrades')
    expect(html).toContain('位阶2 等级 2-4')
    expect(html).toContain('位阶3 等级 5-7')
    expect(html).toContain('位阶4 等级 8-10')
    expect(html).toContain('data-testid="checkbox-tier1-1-0"')
    expect(html).toContain('aria-pressed="true"')
  })
})
