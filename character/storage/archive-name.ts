export const MAX_SAVE_NAME = 200

export function checkSaveName(name: string) {
  if (name.trim().length > MAX_SAVE_NAME) {
    throw new Error("存档名“" + name.trim().slice(0, 28) + "…”超过 200 个字符，请缩短后重试。")
  }
}
