import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { RhodesMulticlassModal } from "@/components/modals/rhodes-multiclass-modal"
import { rhodesIslandCatalog } from "@/data/rhodes-island"

describe("RhodesMulticlassModal", () => {
  it("uses a readable light theme and enables branch selection after choosing a profession", async () => {
    const user = userEvent.setup()
    const mainProfession = rhodesIslandCatalog.professions[0]
    const extraProfession = rhodesIslandCatalog.professions[1]
    const branch = rhodesIslandCatalog.branches.find(item => item.professionId === extraProfession.id)!

    const onConfirm = vi.fn()
    render(
      <RhodesMulticlassModal
        open
        mainProfessionId={mainProfession.id}
        onOpenChange={vi.fn()}
        onConfirm={onConfirm}
      />,
    )

    const dialog = screen.getByRole("dialog")
    const professionSelect = screen.getByLabelText("额外职业")
    const branchSelect = screen.getByLabelText("初始分支")

    expect(dialog).toHaveAttribute("data-rhodes-multiclass-modal")
    expect(professionSelect).toHaveClass("bg-white", "text-slate-800")
    expect(branchSelect).toBeDisabled()

    await user.selectOptions(professionSelect, extraProfession.id)

    expect(branchSelect).not.toBeDisabled()
    expect(branchSelect).toHaveClass("bg-white", "text-slate-800")
    expect(screen.getByRole("option", { name: branch.name })).toBeVisible()

    const domain = rhodesIslandCatalog.domains[0]
    await user.selectOptions(branchSelect, branch.id)
    await user.selectOptions(screen.getByLabelText("领域"), domain.id)
    await user.click(screen.getByRole("button", { name: "确认兼职" }))
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ domain: { id: domain.id, name: domain.name } }),
      expect.arrayContaining([
        expect.objectContaining({ id: extraProfession.id }),
        expect.objectContaining({ id: branch.id }),
        expect.objectContaining({ type: "domain", class: domain.name, level: 1 }),
      ]),
    )
  })
})
