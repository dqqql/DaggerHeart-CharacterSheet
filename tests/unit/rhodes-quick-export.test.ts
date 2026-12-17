import { renderHook } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { exportToHTML } from "@/lib/html-exporter"
import { useSheetStore } from "@/lib/sheet-store"
import { useExportHandlers } from "@/hooks/use-export-handlers"

vi.mock("@/card", () => ({ getStandardCardById: () => undefined }))
vi.mock("@/lib/html-exporter", () => ({ exportToHTML: vi.fn() }))

const previous = document.title
const original = useSheetStore.getState().sheetData
afterEach(() => {
  document.title = previous
  useSheetStore.setState({ sheetData: original })
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it.each(["PDF", "HTML"] as const)("restores the original title after Rhodes %s export", async (format) => {
  vi.useFakeTimers()
  const printing = vi.fn()
  const print = vi.spyOn(window, "print").mockImplementation(() => undefined)
  useSheetStore.setState({ sheetData: { ...createDefaultSheetData("rhodes-island"), name: "测试干员" } })
  document.title = "匕首之心角色卡生成器"
  const { result } = renderHook(() => useExportHandlers({ setIsPrintingAll: printing }))
  const sending = result.current[format === "PDF" ? "handleQuickExportPDF" : "handleQuickExportHTML"]()
  await vi.runAllTimersAsync()
  await sending
  await vi.runAllTimersAsync()
  if (format === "PDF") expect(print).toHaveBeenCalledOnce()
  else
    expect(exportToHTML).toHaveBeenCalledWith(expect.objectContaining({ ruleSetId: "rhodes-island", name: "测试干员" }))
  expect(printing).toHaveBeenLastCalledWith(false)
  expect(document.title).toBe("匕首之心角色卡生成器")
})
