import type { Metadata } from "next"
import type { ReactNode } from "react"

const url = "https://dhsheet.top/card-manager"
const title = "卡包管理 | 匕首之心角色卡生成器"
const description = "导入、管理和检查当前浏览器中的自定义卡包。"

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: url },
  openGraph: { title, description, url, locale: "zh_CN", type: "website" },
  twitter: { title, description, card: "summary" },
}

export default function CardManagerLayout({ children }: { children: ReactNode }) {
  return children
}
