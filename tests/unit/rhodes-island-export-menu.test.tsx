import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { BottomDock } from "@/components/layout/bottom-dock"

describe("Rhodes Island export menu", () => {
  it.each(["daggerheart", "rhodes-island"] as const)("limits preview destinations for %s", ruleSetId => {
    render(
      <BottomDock mode="preview" ruleSetId={ruleSetId} isMobile={false}
        onExportPDF={vi.fn()} onExportHTML={vi.fn()} onExportJSON={vi.fn()}
        onOpenDholExport={vi.fn()} onOpenZootExport={vi.fn()} onClose={vi.fn()} />
    )
    expect(!!screen.queryByTestId("preview-export-dhol-button")).toBe(ruleSetId === "daggerheart")
    expect(!!screen.queryByTestId("preview-export-zoot-button")).toBe(ruleSetId === "rhodes-island")
    expect(screen.queryByText("导出到骰子")).not.toBeInTheDocument()
  })

  it("offers JSON, PDF, HTML, and ZOOT exports, but not daggerheart-only options", async () => {
    const user = userEvent.setup()
    const onOpenZootExport = vi.fn()
    render(
      <BottomDock
        mode="main"
        ruleSetId="rhodes-island"
        isMobile={false}
        isCardDrawerOpen={false}
        characterCount={1}
        onToggleCardDrawer={() => {}}
        onToggleGuide={() => {}}
        onPrintAll={() => {}}
        onOpenZootExport={onOpenZootExport}
        onOpenDholExport={() => {}}
        onQuickExportJSON={() => {}}
        onQuickExportPDF={() => {}}
        onQuickExportHTML={() => {}}
        onOpenCharacterManagement={() => {}}
        onQuickCreateArchive={() => {}}
        onQuickImportFromJSON={() => {}}
        onQuickImportFromHTML={() => {}}
      />,
    )

    await user.click(screen.getByTestId("export-menu-trigger"))

    expect(await screen.findByText("导出 JSON")).toBeInTheDocument()
    expect(screen.getByText("导出 PDF")).toBeInTheDocument()
    expect(screen.getByText("导出 HTML")).toBeInTheDocument()
    expect(screen.getByText("发送到 ZOOT")).toBeInTheDocument()
    expect(screen.queryByText("导出到骰子")).not.toBeInTheDocument()
    expect(screen.queryByText("打开导出预览界面")).not.toBeInTheDocument()

    await user.click(screen.getByTestId("export-zoot-item"))
    expect(onOpenZootExport).toHaveBeenCalledTimes(1)
  })

  it("offers quick JSON import from the archive menu", async () => {
    const user = userEvent.setup()
    const onQuickImportFromJSON = vi.fn()

    render(
      <BottomDock
        mode="main"
        ruleSetId="rhodes-island"
        isMobile={false}
        isCardDrawerOpen={false}
        characterCount={1}
        onToggleCardDrawer={() => {}}
        onToggleGuide={() => {}}
        onPrintAll={() => {}}
        onOpenDholExport={() => {}}
        onQuickExportJSON={() => {}}
        onQuickExportPDF={() => {}}
        onQuickExportHTML={() => {}}
        onOpenCharacterManagement={() => {}}
        onQuickCreateArchive={() => {}}
        onQuickImportFromJSON={onQuickImportFromJSON}
        onQuickImportFromHTML={() => {}}
      />,
    )

    await user.click(screen.getByTestId("archive-menu-trigger"))
    await user.click(await screen.findByTestId("import-json-archive-item"))

    expect(onQuickImportFromJSON).toHaveBeenCalledTimes(1)
  })
})
