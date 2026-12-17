import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useCharacterManagement } from "@/hooks/use-character-management"
import { useSheetAutoSave } from "@/hooks/use-sheet-auto-save"
import {
  addCharacterToMetadataList,
  CHARACTER_DATA_PREFIX,
  CHARACTER_LIST_KEY,
  createNewCharacter,
  loadCharacterById,
  safeCleanupForTesting,
  saveCharacterById,
  setActiveCharacterId,
} from "@/lib/multi-character-storage"
import { useSheetStore } from "@/lib/sheet-store"

function createArchives() {
  const first = addCharacterToMetadataList("First")!.id
  const second = addCharacterToMetadataList("Second")!.id
  saveCharacterById(first, createNewCharacter("First"))
  saveCharacterById(second, createNewCharacter("Second"))
  setActiveCharacterId(first)

  const hook = renderHook(() => {
    const management = useCharacterManagement({ isClient: true, setCurrentTabValue: () => {} })
    useSheetAutoSave(management)
    return management
  })
  expect(hook.result.current.currentCharacterId).toBe(first)
  return { first, second, result: hook.result }
}

function editName(name: string) {
  useSheetStore.getState().setSheetData({ name })
}

function readStoredName(id: string): string {
  return JSON.parse(localStorage.getItem(CHARACTER_DATA_PREFIX + id)!).name
}

describe("character archive autosave", () => {
  beforeEach(() => {
    safeCleanupForTesting()
    vi.useFakeTimers()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.useRealTimers()
    safeCleanupForTesting()
  })

  it("flushes the previous archive before loading and scopes edits during rapid switches", () => {
    const { first, second, result } = createArchives()
    act(() => {
      editName("First edit")
      result.current.switchToCharacter(second)
      expect(readStoredName(first)).toBe("First edit")
      expect(useSheetStore.getState().sheetData.name).toBe("Second")

      editName("Second edit")
      result.current.switchToCharacter(first)
      expect(readStoredName(second)).toBe("Second edit")
      expect(useSheetStore.getState().sheetData.name).toBe("First edit")
      editName("Latest first edit")
    })

    vi.advanceTimersByTime(300)
    expect(readStoredName(first)).toBe("Latest first edit")
    expect(readStoredName(second)).toBe("Second edit")
  })

  it("keeps typing off storage and writes only the latest queued edit", () => {
    const { first } = createArchives()
    const read = vi.spyOn(localStorage, "getItem")
    const write = vi.spyOn(localStorage, "setItem")
    act(() => {
      for (const name of ["F", "Fi", "Fin", "Final"]) {
        editName(name)
        vi.advanceTimersByTime(50)
      }
    })
    expect(read).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()

    vi.advanceTimersByTime(250)
    // Validate the last opened version before publishing, then verify the saved payload.
    const key = CHARACTER_DATA_PREFIX + first
    expect(read.mock.calls).toEqual([[CHARACTER_LIST_KEY], [key], [key]])
    expect(read.mock.invocationCallOrder[1]).toBeLessThan(write.mock.invocationCallOrder[0])
    expect(read.mock.invocationCallOrder[2]).toBeGreaterThan(write.mock.invocationCallOrder[0])
    expect(write.mock.calls.map(([key]) => key)).toEqual([
      CHARACTER_DATA_PREFIX + first,
    ])
    expect(readStoredName(first)).toBe("Final")
  })

  it.each(["visibilitychange", "pagehide", "beforeunload", "beforeprint"] as const)(
    "flushes pending edits on %s",
    (eventName) => {
      const { first } = createArchives()
      act(() => editName("Flushed"))
      expect(readStoredName(first)).toBe("First")

      const target = eventName === "visibilitychange" ? document : window
      if (eventName === "visibilitychange") {
        const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible")
        target.dispatchEvent(new Event(eventName))
        expect(readStoredName(first)).toBe("First")
        visibility.mockReturnValue("hidden")
      }
      target.dispatchEvent(new Event(eventName))
      expect(readStoredName(first)).toBe("Flushed")

      const write = vi.spyOn(localStorage, "setItem")
      vi.advanceTimersByTime(300)
      expect(write).not.toHaveBeenCalled()
    },
  )

  it("flushes the previous archive on import and immediately persists a same-archive replacement", () => {
    const { first, result } = createArchives()
    act(() => {
      editName("Edit before import")
      expect(result.current.createNewCharacterHandler("Imported")).toBe(true)
      useSheetStore.getState().replaceSheetData(createNewCharacter("Imported character"))
    })
    const imported = result.current.currentCharacterId!
    expect(readStoredName(first)).toBe("Edit before import")
    expect(readStoredName(imported)).toBe("Imported character")

    act(() => editName("Import applied as an edit"))
    expect(loadCharacterById(imported)?.name).toBe("Import applied as an edit")
  })

  it("keeps the current archive active when a flush fails and retries on the next switch", () => {
    const { first, second, result } = createArchives()
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.spyOn(window, "alert").mockImplementation(() => {})
    vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => {
      throw new DOMException("Storage is full", "QuotaExceededError")
    })

    act(() => {
      editName("Retried edit")
      result.current.switchToCharacter(second)
    })
    expect(result.current.currentCharacterId).toBe(first)
    expect(readStoredName(first)).toBe("First")

    act(() => result.current.switchToCharacter(second))
    expect(result.current.currentCharacterId).toBe(second)
    expect(readStoredName(first)).toBe("Retried edit")
    expect(readStoredName(second)).toBe("Second")
  })
})
