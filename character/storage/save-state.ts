import { create } from "zustand"

type Status = "saving" | "saved" | "failed"
export const useSaveState = create(() => ({ status: "saved" as Status, message: "" }))
let revision = 0
export function reportSaving() {
  ++revision
  useSaveState.setState({ status: "saving", message: "" })
}
export function reportFailure(error: unknown) {
  ++revision
  useSaveState.setState({
    status: "failed",
    message: error instanceof Error && error.name === "QuotaExceededError"
      ? "浏览器空间不足，请先导出当前角色，再腾出空间。"
      : "本次保存未完成，请重试或导出当前角色。",
  })
}

export function trackSave(pending: Promise<void>, verify: () => void) {
  const ticket = ++revision
  useSaveState.setState({ status: "saving", message: "" })
  pending.then(() => {
    if (revision !== ticket) return
    verify()
    useSaveState.setState({ status: "saved", message: "" })
  }).catch(error => {
    if (revision === ticket) reportFailure(error)
  })
}
