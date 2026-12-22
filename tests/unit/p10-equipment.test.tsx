import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { HOPE_PACKAGE } from "@/card/market/download"
import type { BatchInfo } from "@/card/stores/store-types"
import { useUnifiedCardStore } from "@/card/stores/unified-card-store"
import { ArmorSelectionModal } from "@/components/modals/armor-selection-modal"
import { WeaponSelectionModal } from "@/components/modals/weapon-selection-modal"
import { allWeapons } from "@/data/list/all-weapons"
import { readBundledHopeFear } from "@/card/market/bundled"
import { hopeFearArmorItems, hopeFearWeapons } from "@/data/list/hope-fear-equipment"
import { validateAndProcessCharacterData } from "@/lib/character-data-validator"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { aggregatePresetEquipmentEffects, packArmorSelectionId, packWeaponSelectionId } from "@/lib/preset-equipment"
import { useSheetStore } from "@/lib/sheet-store"

const original = useUnifiedCardStore.getState().batches
const store = useSheetStore.getState()
const sheet = () => useSheetStore.getState().sheetData
const hope = { id: "market", packageId: HOPE_PACKAGE, name: "希望与恐惧" } as BatchInfo
const other = { ...hope, packageId: "another-package" }
const { effects: armorEffects, ...armor } = hopeFearArmorItems.find(item => item.名称 === "鳞甲")!
const { effects: weaponEffects, ...weapon } = hopeFearWeapons.find(item => item.名称 === "符文盾")!

afterEach(() => {
  useUnifiedCardStore.setState({ batches: original })
  store.replaceSheetData(createDefaultSheetData())
})

describe("P10.1 pack equipment", () => {
  it("only accepts matching Hope & Fear fields, including tier, weapon slot and feature text", () => {
    expect(armorEffects).toBeDefined()
    expect(weaponEffects).toBeDefined()
    expect(packArmorSelectionId(hope, armor)).toBe(armor.名称)
    expect(packWeaponSelectionId(hope, weapon)).toBe(weapon.id)
    expect(JSON.parse(packArmorSelectionId(other, armor))).toEqual(armor)
    expect(JSON.parse(packWeaponSelectionId(other, weapon))).toEqual(weapon)
    for (const field of Object.keys(armor)) {
      const modified = { ...armor, [field]: "changed" }
      expect(JSON.parse(packArmorSelectionId(hope, modified))).toEqual(modified)
    }
    for (const field of Object.keys(weapon)) {
      const modified = { ...weapon, [field]: "changed" }
      expect(JSON.parse(packWeaponSelectionId(hope, modified))).toEqual(modified)
    }
  })

  it("retains the selected armor data through reload without reapplying the old modifier", () => {
    const changed = { ...armor, 护甲值: 7, 伤害阈值: "9/19", 描述: "市场版说明" }
    const batch = { ...hope, equipment: { armor: [changed], weapons: [] } }
    useUnifiedCardStore.setState({ batches: new Map([[batch.id, batch]]) })
    store.selectArmor(packArmorSelectionId(hope, armor))
    expect(aggregatePresetEquipmentEffects(sheet()).attributes.finesse).toBe(-1)
    render(<ArmorSelectionModal isOpen title="护甲" onClose={vi.fn()} onSelect={store.selectArmor} />)
    fireEvent.click(screen.getByText("市场版说明"))
    const reopened = validateAndProcessCharacterData(JSON.parse(JSON.stringify(sheet())), "json")
    expect(reopened.valid).toBe(true)
    store.replaceSheetData(reopened.data!)
    expect(sheet()).toMatchObject({
      armorName: armor.名称, armorBaseScore: "7", armorThreshold: "9/19",
      armorFeature: "笨重: 市场版说明", armorSelection: { mode: "custom" },
    })
    expect(aggregatePresetEquipmentEffects(sheet()).attributes.finesse).toBe(0)
  })

  it("passes the selected weapon fields through the inventory picker and isolates Rhodes Island", () => {
    const changed = { ...weapon, id: "market-resource", 伤害: "d12", 描述: "市场版说明" }
    const batch = { ...hope, equipment: { weapons: [changed], armor: [] } }
    useUnifiedCardStore.setState({ batches: new Map([[batch.id, batch]]) })
    const select = vi.fn()
    const props = { isOpen: true, title: "武器", onClose: vi.fn(), onSelect: select, weaponSlotType: "inventory" as const }
    const modal = render(<WeaponSelectionModal {...props} />)
    fireEvent.change(screen.getByPlaceholderText("搜索武器..."), { target: { value: "市场版说明" } })
    fireEvent.click(screen.getByText("市场版说明"))
    expect(select).toHaveBeenCalledWith(JSON.stringify(changed), "secondary")
    modal.rerender(<WeaponSelectionModal {...props} isRhodesIsland />)
    expect(screen.queryByText("市场版说明")).toBeNull()
  })

  it.each(["血杖", "蓟弓"])("keeps a same-named pack weapon separate from %s", name => {
    const base = allWeapons.find(item => item.名称 === name)!
    const extra = { ...base, id: "different", 描述: "自己的说明" }
    expect(JSON.parse(packWeaponSelectionId(hope, extra))).toEqual(extra)
  })

  it("uses the actual bundled fields for equipment without automatic modifiers", async () => {
    const { equipment } = await readBundledHopeFear()
    const batch = { ...hope, equipment }
    useUnifiedCardStore.setState({ batches: new Map([[batch.id, batch]]) })
    const select = vi.fn()
    render(<ArmorSelectionModal isOpen title="护甲" onClose={vi.fn()} onSelect={select} />)
    fireEvent.click(screen.getByText("法师长袍"))
    expect(JSON.parse(select.mock.calls[0][0]).名称).toBe("法师长袍")
  })
})
