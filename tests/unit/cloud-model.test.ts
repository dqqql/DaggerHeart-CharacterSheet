import { describe, expect, it } from "vitest"
import { createDefaultSheetData } from "@/lib/default-sheet-data"
import { canUseUnion, cloudSnapshotSchema, snapshotContent, unionSnapshots, type CloudCharacter, type CloudSnapshot } from "@/character/cloud/model"
import { keepLocalImages, textOnlySheet } from "@/character/cloud/text-only"

function character(id: string): CloudCharacter {
  return { id, originId: id, saveName: id, ruleSetId: "daggerheart", createdAt: "2026-01-01", lastModified: "2026-01-01",
    sheet: { ...createDefaultSheetData("daggerheart"), name: id } }
}
const snapshot = (characters: CloudCharacter[]): CloudSnapshot => ({ version: 1, characters })

describe("cloud collection reconciliation", () => {
  it("retains 10 unchanged, 5 changed, 5 old and 5 new cards as the requested 25", () => {
    const cloud = snapshot(Array.from({ length: 15 }, (_, i) => character("card-" + i)))
    const local = structuredClone(cloud)
    for (const item of local.characters.slice(0, 5)) item.sheet.level = "2"
    local.characters.push(...Array.from({ length: 5 }, (_, i) => character("new-" + i)))
    const union = unionSnapshots(local, cloud)
    expect(union.characters).toHaveLength(25)
    expect(new Set(union.characters.map(item => item.id)).size).toBe(25)
    expect(union.characters.filter(item => item.originId === "card-0").map(item => item.sheet.level).sort()).toEqual(["1", "2"])
    expect(canUseUnion(union)).toBe(true)
  })
  it("disallows the requested 35-card union and allows exactly 30", () => {
    const cloud = snapshot(Array.from({ length: 15 }, (_, i) => character("card-" + i)))
    const local = structuredClone(cloud)
    for (const item of local.characters.slice(0, 5)) item.sheet.level = "2"
    local.characters.push(...Array.from({ length: 15 }, (_, i) => character("new-" + i)))
    expect(unionSnapshots(local, cloud).characters).toHaveLength(35)
    expect(canUseUnion(unionSnapshots(local, cloud))).toBe(false)
    local.characters.splice(-5)
    expect(unionSnapshots(local, cloud).characters).toHaveLength(30)
    expect(canUseUnion(unionSnapshots(local, cloud))).toBe(true)
  })
  it("ignores timestamps, JSON member order and list order; keeps intentional local copies", () => {
    const original = snapshot([character("one"), character("two")])
    const changed = structuredClone(original)
    changed.characters.reverse()
    changed.characters[0].lastModified = "2099-12-31"
    changed.characters[0].sheet = Object.fromEntries(Object.entries(changed.characters[0].sheet).reverse()) as CloudCharacter["sheet"]
    expect(snapshotContent(changed)).toBe(snapshotContent(original))
    expect(unionSnapshots(original, changed).characters).toHaveLength(2)
    const copied = { ...character("three"), sheet: original.characters[0].sheet }
    expect(unionSnapshots(snapshot([...original.characters, copied]), changed).characters).toHaveLength(3)
  })
  it("keeps a merged version's stable origin across later logins", () => {
    const cloud = snapshot([character("one")])
    const local = structuredClone(cloud)
    local.characters[0].sheet.level = "2"
    const union = unionSnapshots(local, cloud)
    expect(unionSnapshots(union, structuredClone(union)).characters).toHaveLength(2)
  })
  it("enforces 30 per ruleset and rejects duplicate archive IDs or mismatched rules", () => {
    const both = snapshot(Array.from({ length: 30 }, (_, i) => character("srd-" + i)))
    both.characters.push(...Array.from({ length: 30 }, (_, i) => {
      const item = character("rhodes-" + i)
      return { ...item, ruleSetId: "rhodes-island" as const, sheet: createDefaultSheetData("rhodes-island") }
    }))
    expect(cloudSnapshotSchema.safeParse(both).success).toBe(true)
    both.characters.push(character("too-many"))
    expect(cloudSnapshotSchema.safeParse(both).success).toBe(false)
    expect(cloudSnapshotSchema.safeParse(snapshot([character("same"), character("same")])).success).toBe(false)
    expect(cloudSnapshotSchema.safeParse(snapshot([{ ...character("one"), ruleSetId: "rhodes-island" }])).success).toBe(false)
  })
  it("uploads only exported text JSON and preserves device images on download", () => {
    const local = createDefaultSheetData("daggerheart")
    local.characterImage = "data:image/png;base64,AVATAR"
    local.companionImage = "blob:companion"
    local.cards = [{ id: "card", name: "原文", description: "需要保留的卡文", imageUrl: "blob:card", packageImageKey: "held:one", hasLocalImage: true }] as typeof local.cards
    const text = textOnlySheet(local)
    expect(JSON.stringify(text)).not.toMatch(/AVATAR|blob:|held:|packageImageKey/)
    expect(text.cards[0].description).toBe("需要保留的卡文")
    const download = keepLocalImages({ ...text, name: "云端名字" }, local)
    expect(download.name).toBe("云端名字")
    expect(download.characterImage).toBe(local.characterImage)
    expect(download.cards[0].packageImageKey).toBe("held:one")
  })
})
