'use client'

import { PageHeader } from '@/components/page-header'
import { CardMarkdown } from '@/components/ui/card-markdown'
import { useSheetFields } from '@/lib/sheet-store'
import { getCharacterTier } from '@/character/progression/tiers'
import { MARTIAL_STANCES, MARTIAL_STANCE_TIERS, MARTIAL_STANCE_RULES } from '@/character/martial-stances/catalog'
import { MARTIAL_STANCE_STYLES } from './martial-stances/styles'

export default function CharacterSheetPageMartialStances() {
  const sheet = useSheetFields('name', 'level')
  const tier = Number(getCharacterTier(sheet.level) ?? 0)

  return (
    <section className="a4-page martial-stance-sheet" aria-label="武术架势参考表">
      <style>{MARTIAL_STANCE_STYLES}</style>
      <PageHeader />
      <header className="martial-stance-heading">
        <div><h1>武术架势 <span>MARTIAL STANCES</span></h1><p>武艺达人 · 架势参考表</p></div>
        <div className="martial-stance-character"><strong>{sheet.name || '我的角色'}</strong><span>等级 {sheet.level || '—'} · 位阶 {tier || '—'}</span></div>
      </header>

      <div className="martial-stance-tiers">
        {MARTIAL_STANCE_TIERS.map(stanceTier => (
          <section key={stanceTier} className="martial-stance-tier" aria-label={`位阶 ${stanceTier} 架势`}>
            <h2>位阶 {stanceTier}<span>{['等级 1', '等级 2–4', '等级 5–7', '等级 8–10'][stanceTier - 1]}</span></h2>
            {MARTIAL_STANCES.filter(stance => stance.tier === stanceTier).map(stance => {
              return <article key={stance.id} className="martial-stance-entry" data-stance-id={stance.id}>
                <div className="martial-stance-entry-heading">
                  <h3>{stance.name}<span>{stance.english}</span></h3>
                </div>
                <CardMarkdown className="martial-stance-effect">{stance.effect}</CardMarkdown>
              </article>
            })}
          </section>
        ))}
      </div>
      <div className="martial-stance-rules">
        {MARTIAL_STANCE_RULES.map(rule => <section key={rule.title}><h2>{rule.title}</h2><p>{rule.text}</p></section>)}
      </div>
      <div className="martial-stance-sheet-gap" />
      <footer className="martial-stance-footer"><span>武艺达人 · 武术架势</span><span>16 种架势 · 1 / 1</span></footer>
    </section>
  )
}
