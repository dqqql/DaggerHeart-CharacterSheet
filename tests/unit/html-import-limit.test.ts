import { expect, it, vi } from "vitest"
import { confirmHTMLSize, HTML_IMPORT_LIMIT } from "@/character/storage/html-size"
import { importCharacterFromHTMLFile } from "@/lib/html-importer"

it("warns at the same byte boundary that stops HTML reimport", async () => {
  expect(HTML_IMPORT_LIMIT).toBe(100 * 1024 * 1024)
  const prompt = vi.spyOn(window, "confirm").mockReturnValue(false)
  try {
    expect(confirmHTMLSize(HTML_IMPORT_LIMIT)).toBe(true)
    expect(prompt).not.toHaveBeenCalled()
    expect(confirmHTMLSize(HTML_IMPORT_LIMIT + 1)).toBe(false)
    expect(prompt).toHaveBeenCalledWith(expect.stringContaining("无法回导"))
    const file = new File([], "hero.html", { type: "text/html" })
    Object.defineProperty(file, "size", { value: HTML_IMPORT_LIMIT + 1 })
    const result = await importCharacterFromHTMLFile(file)
    expect(result.success).toBe(false)
    expect(result.error).toContain("无法回导")
  } finally {
    prompt.mockRestore()
  }
})
