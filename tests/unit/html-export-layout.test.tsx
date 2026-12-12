import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { getHTMLContent } from '@/lib/html-exporter'
import { createDefaultSheetData } from '@/lib/default-sheet-data'
import { HeaderSection } from '@/components/character-sheet-sections/header-section'
import { ProfessionTitle } from '@/components/layout/daggerheart-paper'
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
  it('keeps the generated fallback stylesheet current with print layouts', async () => {
    const { embeddedStyles } = await import('@/lib/embedded-styles')
    expect(embeddedStyles).toContain('[data-dh-page')
    expect(embeddedStyles).toContain('.dh-profession-editor')
    expect(embeddedStyles).toContain('.beast-form-sheet')
    expect(embeddedStyles).toContain('.rhodes-island-shell')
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

  it('keeps preset profession artwork in place', () => {
    const preset = { id: 'Seraph', name: '神使', class: '神使' } as StandardCard
    const { container } = render(<ProfessionTitle card={preset} name="神使" />)
    expect(container.querySelector('img.dh-profession-art')?.getAttribute('src')).toMatch(/profession-headers\/seraph\.webp$/)
    expect(container.querySelector('.dh-profession-label')).toBeNull()
  })
})
