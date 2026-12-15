import { fireEvent, render, screen, within } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { HeaderSection } from "@/components/character-sheet-sections/header-section"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { useSheetStore } from "@/lib/sheet-store"

it("keeps the character name draft local until CJK composition ends", () => {
  useSheetStore.setState({ sheetData: createDefaultSheetData() })
  const noop = () => {}
  render(
    <HeaderSection
      onOpenProfessionModal={noop}
      onOpenAncestryModal={noop}
      onOpenCommunityModal={noop}
      onOpenSubclassModal={noop}
      onToggleMixedAncestry={noop}
    />,
  )
  const input = screen.getByRole("textbox", { name: "名称" })
  const priorState = useSheetStore.getState()
  const listener = vi.fn()
  const unsubscribe = useSheetStore.subscribe(listener)

  try {
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: "ling" } })
    expect(input).toHaveValue("ling")
    expect(useSheetStore.getState()).toBe(priorState)
    expect(listener).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: "鈴蘭" } })
    fireEvent.compositionEnd(input, { data: "鈴蘭" })
    expect(input).toHaveValue("鈴蘭")
    expect(useSheetStore.getState().sheetData.name).toBe("鈴蘭")
    expect(listener).toHaveBeenCalledOnce()
  } finally {
    unsubscribe()
  }
})

it("commits a typed level once on blur and uses the same progression as the button", () => {
  const data = createDefaultSheetData()
  data.level = "8"
  data.proficiency = [true, true, true, true, false, false]
  data.agility!.checked = true
  useSheetStore.setState({ sheetData: data })
  const noop = () => {}
  const { container } = render(<HeaderSection onOpenProfessionModal={noop} onOpenAncestryModal={noop}
    onOpenCommunityModal={noop} onOpenSubclassModal={noop} onToggleMixedAncestry={noop} />)
  const input = container.querySelector<HTMLInputElement>('input[name="level"]')!
  const listener = vi.fn()
  const stop = useSheetStore.subscribe(listener)
  try {
    for (const value of ["", "1", "10"]) fireEvent.change(input, { target: { value } })
    expect(listener).not.toHaveBeenCalled()
    fireEvent.blur(input)
    expect(listener).toHaveBeenCalledOnce()
    expect(useSheetStore.getState().sheetData.agility?.checked).toBe(true)
    fireEvent.change(input, { target: { value: "1" } })
    fireEvent.blur(input)
    fireEvent.click(within(container).getByRole("button", { name: "Level Up!" }))
    expect(useSheetStore.getState().sheetData).toMatchObject({
      level: "2", proficiency: [true, true, false, false, false, false],
    })
  } finally {
    stop()
  }
})
