import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import sharp from "sharp"
import { describe, expect, it } from "vitest"

import { rhodesIslandCatalog, rhodesIslandCards } from "@/data/rhodes-island"
import { getRhodesSecondaryDomainSelectionOptions } from "@/lib/rulesets/rhodes-island/domain-filter"

const root = process.cwd()
const addedDomains = ["暗流", "聚焦"] as const

describe("Rhodes Island 2026-11-26 additions", () => {
  it("contains all three new Guard branches with complete progression and domain recommendations", () => {
    const expected = {
      解放者: ["聚焦", "远见"],
      撼地者: ["暗流", "迅攻"],
      本源近卫: ["聚焦", "暗流"],
    }

    for (const [name, domains] of Object.entries(expected)) {
      const branch = rhodesIslandCatalog.branches.find(item => item.profession === "近卫" && item.name === name)
      const runtime = rhodesIslandCards.find(item => item.id === branch?.id)
      expect(branch, name).toBeDefined()
      expect(branch?.recommendedDomains).toEqual(domains)
      expect(branch?.stages.map(stage => stage.level)).toEqual([1, 2, 5, 8])
      expect(branch?.stages.slice(0, 3).every(stage => stage.branchFeature.length > 0)).toBe(true)
      expect(branch?.stages[2].professionFeature).toContain(`狭路相逢-${name}`)
      expect(branch?.modules.x.description).toContain("希望特性提升")
      expect(branch?.modules.y.description).toContain("追加第二职业特性")
      expect(runtime?.type).toBe("subclass")
      expect(runtime?.cardSelectDisplay.item3).toBe(`第二领域推荐：${domains.join("/")}`)
    }
  })

  it("publishes 21 illustrated cards for each new domain across levels 1–10", async () => {
    for (const domain of addedDomains) {
      const entries = rhodesIslandCatalog.domainCards.filter(card => card.domain === domain)
      const runtime = rhodesIslandCards.filter(card => card.type === "domain" && card.class === domain)
      const slug = domain === "暗流" ? "undercurrent" : "focus"
      expect(entries).toHaveLength(21)
      expect(runtime).toHaveLength(21)
      expect([...new Set(entries.map(card => card.level))].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
      expect(getRhodesSecondaryDomainSelectionOptions().some(option => option.value === domain)).toBe(true)
      for (const extension of ["png", "svg"]) {
        expect(existsSync(join(root, "public", "rhodes-island", "domain-icons", `${slug}.${extension}`))).toBe(true)
      }
      for (const card of entries) {
        expect(card.description.length).toBeGreaterThan(0)
        expect(card.imageUrl).toMatch(new RegExp(`^/rhodes-island/domains/${slug}/[a-f0-9]{12}\\.webp$`))
        expect(runtime.find(item => item.id === card.id)?.imageUrl).toBe(card.imageUrl)
        const path = join(root, "public", card.imageUrl)
        expect(existsSync(path)).toBe(true)
        const metadata = await sharp(path).metadata()
        expect([metadata.format, metadata.width, metadata.height]).toEqual(["webp", 750, 1050])
      }
    }
  })

  it("keeps precompiled builtin cards and automation rules in sync", () => {
    const payload = JSON.parse(readFileSync(join(root, "data/cards/builtin-rhodes-island.compiled.json"), "utf8"))
    const metadata = JSON.parse(readFileSync(join(root, "data/cards/builtin-metadata.json"), "utf8"))
    const rules = JSON.parse(readFileSync(join(root, "data/rhodes-island/rules.compiled.json"), "utf8"))
    expect(payload.cardCount).toBe(408)
    expect(metadata.summaries["rhodes-island"].cardCount).toBe(408)
    expect(payload.cardIdsByType.domain).toHaveLength(278)
    expect(rules.branches).toHaveLength(73)
    for (const name of ["解放者", "撼地者", "本源近卫"]) {
      expect(rules.branches.some((branch: { name: string }) => branch.name === name)).toBe(true)
    }
  })
})
