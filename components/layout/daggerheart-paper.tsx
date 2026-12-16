import type { CSSProperties, ReactNode } from "react"
import type { StandardCard } from "@/card/card-types"
import { DOMAIN_COLORS, PROFESSION_THEMES, resolveProfessionThemeId, resolveDomainId, themeColors } from "@/character/appearance/theme"
import { getBasePath } from "@/lib/utils"
import "./daggerheart-paper.css"
import "./native-editor.css"
import "./mobile-sheet.css"

export function DaggerheartTypeface() {
  const url = getBasePath() + "/print-templates/form-ink.woff2"
  return <style>{`@font-face{font-family:"Reference Ink";src:url("${url}") format("woff2");font-display:swap}`}</style>
}

export function sheetStyle(card?: StandardCard) {
  const { primary, secondary } = themeColors("auto", card)
  return {
    width: "210mm",
    "--dh-ink": primary,
    "--dh-accent": secondary,
  } as CSSProperties
}

export function ProfessionTitle({ card, name }: { card?: StandardCard; name?: string }) {
  const id = resolveProfessionThemeId(card)
  const domains = [card?.cardSelectDisplay?.item1, card?.cardSelectDisplay?.item2].filter(Boolean)
  const title = name || card?.name
  const separator = title?.lastIndexOf(" - ") ?? -1
  const label = domains.length && separator >= 0 && title?.slice(separator + 3).trim() === domains.join("&")
    ? title.slice(0, separator).trimEnd()
    : title
  if (!id || label !== PROFESSION_THEMES[id].name) {
    return <span className="dh-profession-label">
      {label || <span className="print:hidden">选择职业</span>}
      {!!domains.length && <span className="dh-domain-badges">{domains.map((domain, index) => {
        const key = resolveDomainId(domain!)
        return <span key={index} style={{ color: key ? DOMAIN_COLORS[key] : "#3d3d3d" }}>{domain}</span>
      })}</span>}
    </span>
  }
  return <img className="dh-profession-art" src={`${getBasePath()}/profession-headers/${id}.webp`} alt={[label, card?.cardSelectDisplay?.item1, card?.cardSelectDisplay?.item2].filter(Boolean).join("，")} />
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="dh-panel" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  )
}
