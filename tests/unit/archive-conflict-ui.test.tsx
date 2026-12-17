import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { SaveStatus } from "@/components/ui/save-status"
import { useCharacterManagement } from "@/hooks/use-character-management"
import { useSheetAutoSave } from "@/hooks/use-sheet-auto-save"
import { CHARACTER_DATA_PREFIX, createArchive, getActiveCharacterId, loadCharacterById } from "@/lib/multi-character-storage"
import { useSheetStore } from "@/lib/sheet-store"
import { flushPendingSheetSaves } from "@/lib/sheet-auto-save-bridge"

function Editor() {
  const state = useCharacterManagement({ isClient: true, setCurrentTabValue: vi.fn() })
  useSheetAutoSave(state)
  return <SaveStatus id={state.currentCharacterId} onRecover={state.recoverConflict} />
}

it("shows the conflict proactively, allows emergency export and forks an unsaved queue without replay", async () => {
  localStorage.clear()
  const { characterId } = createArchive("原档", "daggerheart")
  const key = CHARACTER_DATA_PREFIX + characterId
  render(<Editor />)
  const raw = JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), name: "新姓名" })
  localStorage.setItem(key, raw)
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key, newValue: raw })) })
  expect(screen.getByRole("alert").textContent).toContain("其他标签页")
  expect(screen.getByText("紧急导出 JSON")).toBeTruthy()
  expect(screen.getByText("重新载入")).toBeTruthy()
  act(() => useSheetStore.setState(state => ({ sheetData: { ...state.sheetData, name: "本页姓名" } })))
  const log = vi.spyOn(console, "error")
  try {
    act(() => { expect(() => flushPendingSheetSaves()).toThrow(/其他标签/) })
    expect(log).not.toHaveBeenCalled()
  } finally { log.mockRestore() }
  fireEvent.click(screen.getByText("另存为新档"))
  await waitFor(() => expect(getActiveCharacterId()).not.toBe(characterId))
  flushPendingSheetSaves()
  expect(loadCharacterById(getActiveCharacterId()!)?.name).toBe("本页姓名")
  expect(localStorage.getItem(key)).toBe(raw)
  expect(screen.getByText("已保存")).toBeTruthy()
})
