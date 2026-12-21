import { primaryWeapons, Weapon as BaseWeapon } from "./primary-weapon";
import { secondaryWeapons } from "./secondary-weapon";
import { hopeFearPrimaryWeapons, hopeFearSecondaryWeapons } from "./hope-fear-equipment";

// This interface matches the Weapon interface in weapon-selection-modal.tsx
export interface CombinedWeapon extends BaseWeapon {
    id: string;
    weaponType: "primary" | "secondary";
}

export const allWeapons: CombinedWeapon[] = [
    ...primaryWeapons.map((weapon) => ({
        ...weapon,
        id: weapon.名称, // Add id from 名称
        weaponType: "primary" as const,
    })),
    ...secondaryWeapons.map((weapon) => ({
        ...weapon,
        id: weapon.名称, // Add id from 名称
        weaponType: "secondary" as const,
    })),
];

// The base catalog and Hope & Fear both have 血杖 and 蓟弓, with different text.
// These IDs are only used by the picker. Saves still use the equipment name.
const withHopeFear: CombinedWeapon[] = [
    ...allWeapons,
    ...hopeFearPrimaryWeapons.map(weapon => ({ ...weapon, id: "hope-fear:" + weapon.名称, weaponType: "primary" as const })),
    ...hopeFearSecondaryWeapons.map(weapon => ({ ...weapon, id: "hope-fear:" + weapon.名称, weaponType: "secondary" as const })),
];

export function getAllWeapons(includeHopeFear: boolean): CombinedWeapon[] {
    return includeHopeFear ? withHopeFear : allWeapons;
}
