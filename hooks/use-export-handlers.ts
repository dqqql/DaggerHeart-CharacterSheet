import { useCallback } from "react"
import { exportCharacterData } from "@/lib/storage"
import { getRuleSetModule } from "@/lib/rulesets/registry"
import type { SheetData } from "@/lib/sheet-data"
import { useSheetStore } from "@/lib/sheet-store"

const WAIT_TIMEOUT = 10000
const CHECK_INTERVAL = 100
const RENDER_DELAY = 300

interface UseExportHandlersProps {
  setIsPrintingAll: (value: boolean) => void
}

function waitForAllImagesLoaded(): Promise<void> {
  return new Promise((resolve) => {
    const startTime = Date.now()

    const checkImages = () => {
      const images = document.querySelectorAll("img")
      const total = images.length

      if (total === 0) {
        setTimeout(resolve, RENDER_DELAY)
        return
      }

      let loaded = 0
      images.forEach((image) => {
        if (image.complete) {
          loaded += 1
        }
      })

      const elapsed = Date.now() - startTime

      if (loaded === total) {
        console.log(`[ExportHandlers] All images loaded (${loaded}/${total})`)
        setTimeout(resolve, RENDER_DELAY)
      } else if (elapsed >= WAIT_TIMEOUT) {
        console.log(`[ExportHandlers] Image loading timed out (${loaded}/${total})`)
        resolve()
      } else {
        setTimeout(checkImages, CHECK_INTERVAL)
      }
    }

    setTimeout(checkImages, 200)
  })
}

export function useExportHandlers({
  setIsPrintingAll,
}: UseExportHandlersProps) {
  const handlePrintAll = useCallback(async () => {
    const formData = useSheetStore.getState().sheetData
    const { getStandardCardById } = await import("@/card")

    const getCardClass = (cardId: string | undefined): string => {
      if (!cardId) return "()"

      try {
        const card = getStandardCardById(cardId)
        return card?.class ? String(card.class) : "()"
      } catch (error) {
        console.error("Error getting card class:", error)
        return "()"
      }
    }

    const name = formData.name || "()"
    const level = formData.level || "()"
    const ancestry1Class = getCardClass(formData.ancestry1Ref?.id)
    const professionClass = getCardClass(formData.professionRef?.id)
    const ancestry2Class = getCardClass(formData.ancestry2Ref?.id)
    const communityClass = getCardClass(formData.communityRef?.id)

    document.title = `${name}-${professionClass}-${ancestry1Class}-${ancestry2Class}-${communityClass}-LV${level}`
    setIsPrintingAll(true)

    await new Promise((resolve) => setTimeout(resolve, 100))
  }, [setIsPrintingAll])

  const exportHTMLSnapshot = useCallback(async (formData: SheetData) => {
    try {
      const module = getRuleSetModule(formData.ruleSetId)
      const exportData = module.prepareForExport(formData)
      console.log("[ExportHandlers] Starting HTML export")
      const { exportToHTML } = await import("@/lib/html-exporter")
      await exportToHTML(exportData)
      console.log("[ExportHandlers] HTML export completed")
    } catch (error) {
      console.error("[ExportHandlers] HTML export failed:", error)
      alert(`HTML导出失败: ${error instanceof Error ? error.message : "未知错误"}`)
    }
  }, [])

  const handleExportHTML = useCallback(() => exportHTMLSnapshot(useSheetStore.getState().sheetData), [exportHTMLSnapshot])

  const handleExportJSON = useCallback(async () => {
    try {
      const formData = useSheetStore.getState().sheetData
      const module = getRuleSetModule(formData.ruleSetId)
      const exportData = module.prepareForExport(formData)
      await exportCharacterData(exportData)
      console.log("[ExportHandlers] JSON export completed")
    } catch (error) {
      console.error("[ExportHandlers] JSON export failed:", error)
      alert(`JSON导出失败: ${error instanceof Error ? error.message : "未知错误"}`)
    }
  }, [])

  // Rhodes keeps its original print tree. The root layout already mounts
  // PrintHelper, and Next owns the title outside the temporary print session.
  const quickExport = useCallback(async (format: "PDF" | "HTML") => {
    const previousTitle = document.title
    const snapshot = useSheetStore.getState().sheetData
    try {
      await handlePrintAll()
      await waitForAllImagesLoaded()
      if (format === "PDF") {
        window.print()
      } else {
        await exportHTMLSnapshot(snapshot)
      }
    } catch (error) {
      console.error("[ExportHandlers] Quick export failed:", error)
      alert(format + " 导出失败：" + (error instanceof Error ? error.message : "未知错误"))
    } finally {
      document.title = previousTitle
      setIsPrintingAll(false)
    }
  }, [handlePrintAll, exportHTMLSnapshot, setIsPrintingAll])

  const handleQuickExportPDF = useCallback(() => quickExport("PDF"), [quickExport])
  const handleQuickExportHTML = useCallback(() => quickExport("HTML"), [quickExport])

  // JSON needs neither a print tree nor an asynchronous image wait.
  const handleQuickExportJSON = handleExportJSON

  return {
    handlePrintAll,
    handleExportHTML,
    handleExportJSON,
    handleQuickExportPDF,
    handleQuickExportHTML,
    handleQuickExportJSON,
  }
}
