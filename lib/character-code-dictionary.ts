import { ancestryCardConverter, type AncestryCard } from "@/card/ancestry-card/convert"
import { communityCardConverter, type CommunityCard } from "@/card/community-card/convert"
import { domainCardConverter, type DomainCard } from "@/card/domain-card/convert"
import { professionCardConverter, type ProfessionCard } from "@/card/profession-card/convert"
import { subclassCardConverter, type SubClassCard } from "@/card/subclass-card/convert"
import builtinCardPack from "@/data/cards/builtin-base.json"

export interface CharacterCodeCardEntry {
  id: string
  title: string
  text: string
}

export interface CharacterCodeDomainEntry extends CharacterCodeCardEntry {}

export interface CharacterCodeProfessionEntry extends CharacterCodeCardEntry {
  hopeFeature: string
}

const builtinDomainCards = (builtinCardPack.domain || []) as DomainCard[]
const builtinProfessionCards = (builtinCardPack.profession || []) as ProfessionCard[]
const builtinSubclassCards = (builtinCardPack.subclass || []) as SubClassCard[]
const builtinAncestryCards = (builtinCardPack.ancestry || []) as AncestryCard[]
const builtinCommunityCards = (builtinCardPack.community || []) as CommunityCard[]

function buildIndexMap<T extends { id: string }>(entries: T[]): Map<string, number> {
  return new Map(entries.map((entry, index) => [entry.id, index]))
}

// Keep the published dictionary API synchronous while deferring conversion until use.
function lazyArray<T>(build: () => T[]): T[] {
  let value: T[] | undefined
  const getValue = () => (value ??= build())
  return new Proxy([] as T[], {
    get: (_target, property) => Reflect.get(getValue(), property),
    has: (_target, property) => Reflect.has(getValue(), property),
    ownKeys: () => Reflect.ownKeys(getValue()),
    getOwnPropertyDescriptor: (_target, property) => Reflect.getOwnPropertyDescriptor(getValue(), property),
  })
}

function lazyIndexMap<T extends { id: string }>(entries: T[]): Map<string, number> {
  let value: Map<string, number> | undefined
  return new Proxy(new Map<string, number>(), {
    get: (_target, property) => {
      const map = (value ??= buildIndexMap(entries))
      const member = Reflect.get(map, property)
      return typeof member === "function" ? member.bind(map) : member
    },
  })
}

export const CHARACTER_CODE_DOMAIN_DICT_V1: CharacterCodeDomainEntry[] = lazyArray(() => builtinDomainCards.map((card) => {
  const standardCard = domainCardConverter.toStandard(card)

  return {
    id: standardCard.id,
    title: standardCard.name,
    text: standardCard.description || "",
  }
}))

export const CHARACTER_CODE_PROFESSION_DICT_V1: CharacterCodeProfessionEntry[] = lazyArray(() => builtinProfessionCards.map((card) => {
  const standardCard = professionCardConverter.toStandard(card)

  return {
    id: standardCard.id,
    title: standardCard.name,
    text: standardCard.description || "",
    hopeFeature:
      typeof card["希望特性"] === "string"
        ? card["希望特性"]
        : standardCard.professionSpecial?.["希望特性"] || "",
  }
}))

export const CHARACTER_CODE_SUBCLASS_DICT_V1: CharacterCodeCardEntry[] = lazyArray(() => builtinSubclassCards.map((card) => {
  const standardCard = subclassCardConverter.toStandard(card)

  return {
    id: standardCard.id,
    title: standardCard.name,
    text: standardCard.description || "",
  }
}))

export const CHARACTER_CODE_ANCESTRY_DICT_V1: CharacterCodeCardEntry[] = lazyArray(() => builtinAncestryCards.map((card) => {
  const standardCard = ancestryCardConverter.toStandard(card)

  return {
    id: standardCard.id,
    title: standardCard.name,
    text: standardCard.description || "",
  }
}))

export const CHARACTER_CODE_COMMUNITY_DICT_V1: CharacterCodeCardEntry[] = lazyArray(() => builtinCommunityCards.map((card) => {
  const standardCard = communityCardConverter.toStandard(card)

  return {
    id: standardCard.id,
    title: standardCard.name,
    text: standardCard.description || "",
  }
}))

export const CHARACTER_CODE_DOMAIN_ID_TO_INDEX_V1 = lazyIndexMap(CHARACTER_CODE_DOMAIN_DICT_V1)
export const CHARACTER_CODE_PROFESSION_ID_TO_INDEX_V1 = lazyIndexMap(CHARACTER_CODE_PROFESSION_DICT_V1)
export const CHARACTER_CODE_SUBCLASS_ID_TO_INDEX_V1 = lazyIndexMap(CHARACTER_CODE_SUBCLASS_DICT_V1)
export const CHARACTER_CODE_ANCESTRY_ID_TO_INDEX_V1 = lazyIndexMap(CHARACTER_CODE_ANCESTRY_DICT_V1)
export const CHARACTER_CODE_COMMUNITY_ID_TO_INDEX_V1 = lazyIndexMap(CHARACTER_CODE_COMMUNITY_DICT_V1)
