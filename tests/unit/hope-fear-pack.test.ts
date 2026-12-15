import { describe, expect, it } from "vitest"
import pack from "../../public/card-packs/希望与恐惧dhsheet卡包v1.0.json"
import legacyPack from "../../public/card-packs/希望与恐惧SRD车卡器卡包v1.0.json"
import builtin from "../../data/cards/builtin-base.json"
import { useUnifiedCardStore } from "../../card/stores/unified-card-store"
import { getAllWeapons } from "../../data/list/all-weapons"
import { getDaggerheartArmorCatalog, isHopeFearPackActive } from "../../data/list/hope-fear-equipment"
import type { BatchInfo } from "../../card/stores/store-types"

describe("希望与恐惧卡包", () => {
  it.each([[pack, 67], [legacyPack, 72]] as const)("imports package %# without built-in ID collisions", async (source, count) => {
    const store = useUnifiedCardStore.getState()
    const validation = store._validateImportData(source, "import_relaxed")
    expect(validation.errors).toEqual([])
    expect(validation.isValid).toBe(true)
    const converted = await store._convertImportData(source)
    expect(converted.success).toBe(true)
    expect(converted.cards).toHaveLength(count)
    const builtInIds = new Set(Object.values(builtin).filter(Array.isArray).flatMap(cards => cards.map(card => card.id)))
    expect(converted.cards.every(card => !builtInIds.has(card.id))).toBe(true)
  })

  it("keeps the preinstalled delta free of duplicate names", () => {
    const builtInDomainNames = new Set(builtin.domain.map(card => `${card.领域}:${card.名称}`))
    expect(pack.domain.every(card => !builtInDomainNames.has(`${card.领域}:${card.名称}`))).toBe(true)
    for (const key of ["professions", "ancestries", "communities", "domains"] as const) {
      const builtInNames = new Set(builtin.customFieldDefinitions[key])
      expect(pack.customFieldDefinitions[key].every(name => !builtInNames.has(name))).toBe(true)
    }
  })

  it("shows additional equipment only while the imported package is enabled", () => {
    const batch = { name: "希望与恐惧", version: "V20261026", disabled: false, isSystemBatch: false } as BatchInfo
    const batches = new Map([["hope-fear", batch]])
    expect(getAllWeapons(false).some(weapon => weapon.名称 === "武士刀")).toBe(false)
    expect(getDaggerheartArmorCatalog(false).some(armor => armor.名称 === "法师长袍")).toBe(false)
    expect(isHopeFearPackActive(batches)).toBe(true)
    expect(getAllWeapons(isHopeFearPackActive(batches)).some(weapon => weapon.名称 === "武士刀")).toBe(true)
    expect(getDaggerheartArmorCatalog(isHopeFearPackActive(batches)).some(armor => armor.名称 === "法师长袍")).toBe(true)
    batch.disabled = true
    expect(isHopeFearPackActive(batches)).toBe(false)
    batches.clear()
    expect(isHopeFearPackActive(batches)).toBe(false)
  })
})
