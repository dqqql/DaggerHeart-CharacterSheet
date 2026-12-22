import { describe, expect, it } from "vitest"
import builtin from "@/data/cards/builtin-base.json"
import { readBundledHopeFear } from "@/card/market/bundled"
import { useUnifiedCardStore } from "@/card/stores/unified-card-store"
import { aggregatePresetEquipmentEffects, packArmorSelectionId, packWeaponSelectionId } from "@/lib/preset-equipment"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { HOPE_PACKAGE } from "@/card/market/download"
import type { BatchInfo } from "@/card/stores/store-types"
import effects from "@/data/list/hope-fear-effects.json"

describe("内置 PbDH 快照", () => {
  it("uses the market converter without built-in ID collisions", async () => {
    const { data, equipment } = await readBundledHopeFear()
    const store = useUnifiedCardStore.getState()
    expect(store._validateImportData(data, "import_relaxed").errors).toEqual([])
    const converted = await store._convertImportData(data)
    expect(converted.success).toBe(true)
    expect(converted.cards).toHaveLength(356)
    const builtInIds = new Set(Object.values(builtin).filter(Array.isArray).flatMap(cards => cards.map(card => card.id)))
    expect(converted.cards.every(card => !builtInIds.has(card.id))).toBe(true)
    expect(equipment!.weapons.filter(w => w.weaponType === "primary")).toHaveLength(88)
    expect(equipment!.weapons.filter(w => w.weaponType === "secondary")).toHaveLength(36)
    expect(equipment!.armor).toHaveLength(35)
  })

  it("applies exactly the reviewed modifiers across the entire installed catalog", async () => {
    const { equipment } = await readBundledHopeFear()
    const batch = { packageId: HOPE_PACKAGE } as BatchInfo
    const matched: string[] = []
    for (const item of [...equipment!.armor, ...equipment!.weapons]) {
      const sheet = createDefaultSheetData()
      const weapon = "weaponType" in item
      const id = weapon ? packWeaponSelectionId(batch, item) : packArmorSelectionId(batch, item)
      if (!Object.hasOwn(effects, item.名称)) {
        expect(JSON.parse(id)).toEqual(item)
        continue
      }
      matched.push(item.名称)
      if (weapon) {
        expect(id).toBe(item.id)
        sheet[item.weaponType === "primary" ? "primaryWeaponSelection" : "secondaryWeaponSelection"] =
          { mode: "preset", id: item.名称, weaponType: item.weaponType }
      } else {
        expect(id).toBe(item.名称)
        sheet.armorSelection = { mode: "preset", id }
      }
      const result = aggregatePresetEquipmentEffects(sheet)
      expect(result.sources.map(s => s.effects)).toEqual([effects[item.名称 as keyof typeof effects]])
    }
    expect(matched.sort()).toEqual(Object.keys(effects).sort())
  })
})
