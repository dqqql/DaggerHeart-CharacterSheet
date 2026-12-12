import type { CSSProperties, ReactNode } from "react"
import type { StandardCard } from "@/card/card-types"
import { DOMAIN_COLORS, PROFESSION_THEMES, resolveProfessionThemeId } from "@/character/appearance/theme"
import { getBasePath } from "@/lib/utils"
import "./daggerheart-paper.css"

export function DaggerheartTypeface() {
  const url = getBasePath() + "/print-templates/form-ink.woff2"
  return <style>{`@font-face{font-family:"Reference Ink";src:url("${url}") format("woff2");font-display:swap}`}</style>
}

export function sheetStyle(card?: StandardCard) {
  const id = resolveProfessionThemeId(card)
  return {
    width: "210mm",
    "--dh-ink": id ? PROFESSION_THEMES[id].ink : "#373744",
    "--dh-accent": id ? DOMAIN_COLORS[PROFESSION_THEMES[id].domains[0]] : "#916d35",
  } as CSSProperties
}

export function ProfessionTitle({ card, name }: { card?: StandardCard; name?: string }) {
  const id = resolveProfessionThemeId(card)
  const title = id && name?.startsWith(PROFESSION_THEMES[id].name + " ")
    ? PROFESSION_THEMES[id].name
    : name || card?.name
  if (!id || (title && title !== PROFESSION_THEMES[id].name)) {
    return <span className="dh-profession-label">{title || <span className="print:hidden">选择职业</span>}</span>
  }
  return <img className="dh-profession-art" src={`${getBasePath()}/profession-headers/${id}.webp`} alt={title || PROFESSION_THEMES[id].name} />
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="dh-panel" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  )
}
