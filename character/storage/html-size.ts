export const HTML_IMPORT_LIMIT = 100 * 1024 * 1024
export const HTML_SIZE_WARNING = "HTML 文件超过 100 MiB，无法回导。请另存 JSON 备份，或减少图片后重新导出。"

export function confirmHTMLSize(bytes: number) {
  return bytes <= HTML_IMPORT_LIMIT || window.confirm(HTML_SIZE_WARNING + "\n仍要下载这份 HTML 供查看吗？")
}
