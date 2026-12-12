import { afterEach, describe, expect, it, vi } from "vitest"
import type { SheetData } from "@/lib/sheet-data"
import { defaultSheetData } from "@/lib/default-sheet-data"
import { activateSheetArchive, subscribeToSheetAutoSave } from "@/lib/sheet-auto-save-bridge"

type TestState = {
  sheetData: SheetData
  sheetDataGeneration: number
}

function createTestStore(initialState: TestState) {
  let state = initialState
  const listeners = new Set<(state: TestState, previousState: TestState) => void>()

  return {
    getState: () => state,
    subscribe: (listener: (state: TestState, previousState: TestState) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setState: (nextState: TestState) => {
      const previousState = state
      state = nextState
      listeners.forEach((listener) => listener(state, previousState))
    },
  }
}

describe("sheet auto-save bridge", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("debounces edits without requiring a React subscription", () => {
    vi.useFakeTimers()
    activateSheetArchive("character-1")
    const initialData = { ...defaultSheetData, name: "A" }
    const store = createTestStore({
      sheetData: initialData,
      sheetDataGeneration: 0,
    })
    const save = vi.fn()
    const unsubscribe = subscribeToSheetAutoSave({
      store,
      save,
    })

    const firstEdit = { ...initialData, name: "B" }
    store.setState({ sheetData: firstEdit, sheetDataGeneration: 0 })
    vi.advanceTimersByTime(200)
    const secondEdit = { ...firstEdit, name: "C" }
    store.setState({ sheetData: secondEdit, sheetDataGeneration: 0 })

    vi.advanceTimersByTime(299)
    expect(save).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(save).toHaveBeenCalledOnce()
    expect(save).toHaveBeenCalledWith("character-1", secondEdit, false)

    unsubscribe()
  })

  it("starts image writes immediately without treating them as imports", () => {
    activateSheetArchive("portrait")
    const store = createTestStore({ sheetData: defaultSheetData, sheetDataGeneration: 0 })
    const save = vi.fn()
    const unsubscribe = subscribeToSheetAutoSave({ store, save })
    const sheetData = { ...defaultSheetData, characterImage: "data:image/png;base64,YWJj" }
    store.setState({ sheetData, sheetDataGeneration: 0 })
    expect(save).toHaveBeenCalledWith("portrait", sheetData, false)
    unsubscribe()
  })

  it("discards stale snapshots after archive activation and skips the loaded sheet", () => {
    vi.useFakeTimers()
    activateSheetArchive("character-1")
    const initialData = { ...defaultSheetData, name: "Old" }
    const store = createTestStore({
      sheetData: initialData,
      sheetDataGeneration: 0,
    })
    const save = vi.fn()
    const unsubscribe = subscribeToSheetAutoSave({
      store,
      save,
    })

    store.setState({
      sheetData: { ...initialData, name: "Unsaved edit" },
      sheetDataGeneration: 0,
    })
    // Activate the same ID again to verify the epoch, independent of the ID.
    activateSheetArchive("character-1")
    store.setState({
      sheetData: { ...defaultSheetData, name: "Loaded character" },
      sheetDataGeneration: 1,
    })
    vi.advanceTimersByTime(300)

    expect(save).not.toHaveBeenCalled()
    unsubscribe()
  })
})
