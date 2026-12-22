import { convert } from "@/card/market/convert"
import modifiers from "./hope-fear-effects.json"

declare const __HOPE_PRESETS__: Parameters<typeof convert>[0]

// Derived from the same pinned archive as the installer. These are references
// for saved character calculations, never a second equipment selection list.
const { data, equipment } = convert(__HOPE_PRESETS__, new Map())
export const hopeProfessions = data.profession!
const effects = (name: string) => modifiers[name as keyof typeof modifiers]
export const hopeFearArmorItems = equipment.armor.map(item => ({ ...item, effects: effects(item.名称) }))
export const hopeFearWeapons = equipment.weapons.map(item => ({ ...item, effects: effects(item.名称) }))
