import { beforeEach, describe, expect, it } from "vitest"
import { applyCloudSnapshot, createArchive, loadCharacterById, loadCharacterList, safeCleanupForTesting, saveCharacterById } from "@/lib/multi-character-storage"
import { captureLocalSnapshot } from "@/character/cloud/local"
import { reportLoaded } from "@/character/storage/save-state"
import { unionSnapshots } from "@/character/cloud/model"

describe("cloud collection local persistence", () => {
  beforeEach(() => { safeCleanupForTesting(); reportLoaded() })
  it("captures all rules as image-free export JSON", async () => {
    const srd = createArchive("SRD", "daggerheart")
    saveCharacterById(srd.characterId, { ...srd.characterData, characterImage: "data:image/png;base64,ABC" })
    createArchive("RI", "rhodes-island")
    const captured = await captureLocalSnapshot()
    expect(captured.characters.map(item => item.ruleSetId).sort()).toEqual(["daggerheart", "rhodes-island"])
    expect(captured.characters.every(item => item.sheet.sheetFormat === "dhsheet/10")).toBe(true)
    expect(JSON.stringify(captured)).not.toContain("data:image/")
    expect(loadCharacterById(srd.characterId)?.characterImage).toBe("data:image/png;base64,ABC")
  })
  it("applies a union without losing either text version or the local portrait", async () => {
    const created = createArchive("旅人", "daggerheart")
    saveCharacterById(created.characterId, { ...created.characterData, name: "修改前", characterImage: "data:image/png;base64,ABC" })
    const cloud = await captureLocalSnapshot()
    const local = structuredClone(cloud)
    local.characters[0].sheet.name = "修改后"
    const merged = unionSnapshots(local, cloud)
    await applyCloudSnapshot(merged, () => true)
    const all = loadCharacterList().characters
    expect(all).toHaveLength(2)
    expect(all.map(item => loadCharacterById(item.id)?.name).sort()).toEqual(["修改前", "修改后"])
    expect(all.every(item => loadCharacterById(item.id)?.characterImage === "data:image/png;base64,ABC")).toBe(true)
    const next = await captureLocalSnapshot()
    expect(unionSnapshots(next, merged).characters).toHaveLength(2)
  })
  it("rejects malformed cloud collections and locally changed collections without replacing local saves", async () => {
    createArchive("仍在本机", "daggerheart")
    const before = JSON.stringify(loadCharacterList())
    const captured = await captureLocalSnapshot()
    await expect(applyCloudSnapshot(captured, () => false)).rejects.toThrow("本地角色已变化")
    expect(JSON.stringify(loadCharacterList())).toBe(before)
    const invalid = structuredClone(captured)
    Reflect.deleteProperty(invalid.characters[0].sheet, "level")
    await expect(applyCloudSnapshot(invalid, () => true)).rejects.toThrow("云端角色结构无效")
    expect(JSON.stringify(loadCharacterList())).toBe(before)
  })
})
