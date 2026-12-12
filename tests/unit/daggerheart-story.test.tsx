import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { DaggerheartStory } from "@/components/character-sheet-page-two-sections/daggerheart-story"
import { useSheetStore } from "@/lib/sheet-store"

function StoryEditor() {
  const sheet = useSheetStore(state => state.sheetData)
  return <DaggerheartStory sheet={sheet} />
}

const initial = useSheetStore.getState()
afterEach(() => {
  cleanup()
  useSheetStore.setState(initial)
})

describe("Daggerheart story editor", () => {
  it("shows legacy writing and preserves it across question edits and mode changes", () => {
    const legacy = { characterBackground: "过往", characterAppearance: "灰袍", characterMotivation: "寻找同伴" }
    initial.setSheetData(legacy)
    render(<StoryEditor />)
    expect(screen.getByLabelText("背景故事")).toHaveValue("过往")
    expect(screen.getByLabelText("角色形象")).toHaveValue("灰袍")
    expect(screen.getByLabelText("关系与冒险笔记")).toHaveValue("寻找同伴")
    const mode = screen.getByLabelText("关系模式")
    fireEvent.change(mode, { target: { value: "questions" } })
    fireEvent.change(screen.getByLabelText("关系 1 回答"), { target: { value: "朋友" } })
    fireEvent.change(mode, { target: { value: "writing" } })
    expect(useSheetStore.getState().sheetData).toMatchObject(legacy)
    fireEvent.change(mode, { target: { value: "questions" } })
    expect(screen.getByLabelText("关系 1 回答")).toHaveValue("朋友")
  })

  it("opens motivation-only archives and focuses appearance without replacing their text", async () => {
    initial.setSheetData({ characterMotivation: "同行" })
    render(<StoryEditor />)
    expect(screen.getByLabelText("关系与冒险笔记")).toHaveValue("同行")
    fireEvent.change(screen.getByLabelText("关系模式"), { target: { value: "questions" } })
    fireEvent.click(screen.getByText("填写角色介绍"))
    await waitFor(() => expect(screen.getByLabelText("角色形象")).toHaveFocus())
    expect(screen.getByLabelText("关系与冒险笔记")).toHaveValue("同行")
  })
})
