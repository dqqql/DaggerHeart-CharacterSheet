import { checkSaveName } from "@/character/storage/archive-name"
import { visitCards } from "@/character/storage/card-references"
import { importCardImageAttachments } from "@/character/storage/card-image-backup"
import { portableSheet } from "@/character/storage/portable"
import { hydrateImages, warmArchiveImages, prepareImages, removeArchive, stageImages, writeArchive } from "@/character/storage/images"
import { observedArchiveKey, observeArchive, assertArchiveCurrent, commitStorage, roomKeys, writeVerified } from "@/character/storage/commit"
import { normalizeRuleSetId, type SheetData, type CharacterMetadata, type CharacterList, type RuleSetId, type ActiveCharacterRecord } from "./sheet-data"
import { validateSheetData } from "./character-data-validator"
import { createDefaultSheetData } from "./default-sheet-data"
import { migrateSheetData } from "./sheet-data-migration"
import { activateSheetArchive, deactivateSheetArchive, flushPendingSheetSaves } from "./sheet-auto-save-bridge"
import type { CloudSnapshot } from "@/character/cloud/model"
import { cloudSnapshotSchema } from "@/character/cloud/model"
import { CLOUD_APPLIED } from "@/character/cloud/events"
import { keepLocalImages, textOnlySheet } from "@/character/cloud/text-only"

export const CHARACTER_LIST_KEY = "p10_character_list"
export const CHARACTER_DATA_PREFIX = "p10_character_"
export const ACTIVE_CHARACTER_ID_KEY = "p10_active_character_id"
export const ACTIVE_CHARACTER_RECORD_KEY = "p10_active_character_record"
export const MAX_CHARACTERS = 30
export const TRASH_TTL = 7 * 24 * 60 * 60 * 1000
export const CHARACTER_ARCHIVE_SCHEMA_VERSION = 2
export const CHARACTER_LIST_SCHEMA_VERSION = 2
const indexKeys = [CHARACTER_LIST_KEY, ACTIVE_CHARACTER_ID_KEY, ACTIVE_CHARACTER_RECORD_KEY]
const now = () => new Date().toISOString()
const keyOf = (id: string) => {
  if (!id || id === "list") throw new Error("无效存档 ID")
  return CHARACTER_DATA_PREFIX + id
}
export function generateCharacterId() { return crypto.randomUUID() as string }

/** Stage every image before publishing the entire collection in one local commit. */
export async function applyCloudSnapshot(snapshot: CloudSnapshot, unchanged: () => boolean): Promise<void> {
  cloudSnapshotSchema.parse(snapshot)
  for (const item of snapshot.characters) {
    if (!validateSheetData(item.sheet)) throw new Error("云端角色结构无效，已保留本地存档")
  }
  const original = loadCharacterList()
  const list = emptyList()
  list.trash = original.trash
  const reserved = new Set(list.trash.map(item => item.id))
  const staged: { item: CharacterMetadata; data: SheetData }[] = []
  async function prepare(index: number): Promise<void> {
    const source = snapshot.characters[index]
    if (source) {
      const id = reserved.has(source.id) ? generateCharacterId() : source.id
      reserved.add(id)
      const item: CharacterMetadata = { id, cloudOriginId: source.originId, saveName: source.saveName,
        ruleSetId: source.ruleSetId, createdAt: source.createdAt, lastModified: source.lastModified, order: index }
      const local = original.characters.find(entry => entry.id === source.id) ??
        original.characters.find(entry => (entry.cloudOriginId ?? entry.id) === source.originId)
      if (local) await warmArchiveImages(keyOf(local.id))
      const localData = local ? loadCharacterById(local.id) ?? undefined : undefined
      const data = migrateSheetData(keepLocalImages(textOnlySheet(structuredClone(source.sheet)), localData))
      return importCardImageAttachments(data, candidate => stageImages(keyOf(id), candidate, async () => {
        staged.push({ item, data: candidate })
        await prepare(index + 1)
      }))
    }
    if (!unchanged()) throw new Error("本地角色已变化，未替换本地存档，请重新同步")
    list.characters = staged.map(entry => entry.item)
    for (const rule of ["daggerheart", "rhodes-island"] as const) {
      const previous = original.activeCharacterIds?.[rule]
      list.activeCharacterIds![rule] = list.characters.find(item => item.id === previous && item.ruleSetId === rule)?.id ??
        list.characters.find(item => item.ruleSetId === rule)?.id ?? null
    }
    const previousRule = normalizeRuleSetId(original.activeRuleSetId)
    const rule = list.activeCharacterIds![previousRule] ? previousRule : staged[0]?.item.ruleSetId ?? previousRule
    const touched = [...indexKeys, ...original.characters.map(item => keyOf(item.id)), ...staged.map(entry => keyOf(entry.item.id))]
    commitStorage(touched, () => {
      for (const { item, data } of staged) writePayload(item.id, data, item, item.lastModified)
      select(list, list.activeCharacterIds![rule] ?? null, rule)
      for (const old of original.characters) {
        if (!list.characters.some(item => item.id === old.id)) localStorage.removeItem(keyOf(old.id))
      }
    })
    window.dispatchEvent(new Event(CLOUD_APPLIED))
  }
  await prepare(0)
}
type TrashItem = CharacterMetadata & { deletedAt: number }
type Index = CharacterList & { schemaVersion: number; trash: TrashItem[] }
function emptyList(): Index {
  return { schemaVersion: CHARACTER_LIST_SCHEMA_VERSION, characters: [], trash: [], activeCharacterId: null,
    activeRuleSetId: "daggerheart", activeCharacterIds: {}, lastUpdated: now() }
}

function metadata(id: string, name: string, ruleSetId: RuleSetId, order: number): CharacterMetadata {
  return { id, saveName: name.trim() || "未命名存档", ruleSetId, order, createdAt: now(), lastModified: now() }
}

function parseRecord(id: string) {
  const raw = localStorage.getItem(keyOf(id))
  if (!raw) return null
  const data = JSON.parse(raw)
  if (!data || typeof data !== "object" || Array.isArray(data) ||
      typeof data.name !== "string" || (!Array.isArray(data.cards) && data.level == null) ||
      (data.ruleSetId != null && normalizeRuleSetId(data.ruleSetId) !== data.ruleSetId) ||
      (data.cards !== undefined && !Array.isArray(data.cards)) ||
      (data.schemaVersion ?? 0) > CHARACTER_ARCHIVE_SCHEMA_VERSION) return null
  return data
}

function readIndex(): Index | null {
  const raw = localStorage.getItem(CHARACTER_LIST_KEY)
  if (!raw) return null
  let value
  try { value = JSON.parse(raw) } catch { return null }
  if (value?.schemaVersion > CHARACTER_LIST_SCHEMA_VERSION) throw new Error("存档目录来自更新版本，请更新车卡器")
  if (!Array.isArray(value?.characters) || !Array.isArray(value.trash ?? [])) return null
  const seen = new Set<string>()
  for (const entry of [...value.characters, ...(value.trash ?? [])]) {
    if (!entry || typeof entry.id !== "string" || !entry.id || entry.id === "list" || seen.has(entry.id)) return null
    seen.add(entry.id)
  }
  if (value.schemaVersion === CHARACTER_LIST_SCHEMA_VERSION) {
    if (value.characters.some((entry: CharacterMetadata) =>
      typeof entry.saveName !== "string" || typeof entry.lastModified !== "string" ||
      entry.ruleSetId !== normalizeRuleSetId(entry.ruleSetId))) return null
    if (!Array.isArray(value.trash) || value.trash.some((item: TrashItem) => !Number.isFinite(item.deletedAt))) return null
    return value as Index
  }
  const list = emptyList()
  list.characters = value.characters.map((entry: CharacterMetadata, order: number) => ({
    ...metadata(entry.id, entry.saveName || "", normalizeRuleSetId(entry.ruleSetId), order),
    ...entry, ruleSetId: normalizeRuleSetId(entry.ruleSetId),
  }))
  list.activeCharacterId = value.activeCharacterId ?? null
  list.activeRuleSetId = normalizeRuleSetId(value.activeRuleSetId)
  list.activeCharacterIds = value.activeCharacterIds ?? { [list.activeRuleSetId]: list.activeCharacterId }
  commitStorage([CHARACTER_LIST_KEY], () => saveCharacterList(list))
  return list
}

export function loadCharacterList(): Index {
  return readIndex() ?? recoverCharacterListFromDataKeys() ?? emptyList()
}

export function saveCharacterList(list: CharacterList) {
  list.lastUpdated = now()
  writeVerified(CHARACTER_LIST_KEY, { ...list, schemaVersion: CHARACTER_LIST_SCHEMA_VERSION, trash: list.trash ?? [] })
}

export function getCharactersForRuleSet(rule: RuleSetId) {
  return loadCharacterList().characters.filter(c => c.ruleSetId === rule)
}

function add(list: Index, id: string, name: string, rule: RuleSetId) {
  // Restoring an existing overlong name must still let its owner rename it.
  if (!list.trash.some(item => item.id === id)) checkSaveName(name)
  const count = list.characters.filter(c => c.ruleSetId === rule).length
  if (count >= MAX_CHARACTERS) throw new Error("此规则已满 30 档，请先移出一个存档")
  const item = metadata(id, name, rule, count)
  list.characters.push(item)
  return item
}

// Compatibility helper for callers building a list before writing its payloads.
export function addCharacterToMetadataList(name: string, rule: RuleSetId = "daggerheart") {
  const list = loadCharacterList()
  if (list.characters.filter(c => c.ruleSetId === rule).length >= MAX_CHARACTERS) return null
  const item = add(list, generateCharacterId(), name, rule)
  saveCharacterList(list)
  return item
}

function rememberSelection(list: Index, id: string | null, rule: RuleSetId) {
  list.activeCharacterId = id
  list.activeRuleSetId = rule
  list.activeCharacterIds = { ...list.activeCharacterIds, [rule]: id }
  const record: ActiveCharacterRecord = { ruleSetId: rule, characterId: id }
  if (id) writeVerifiedString(ACTIVE_CHARACTER_ID_KEY, id)
  else localStorage.removeItem(ACTIVE_CHARACTER_ID_KEY)
  writeVerified(ACTIVE_CHARACTER_RECORD_KEY, record)
  saveCharacterList(list)
}

function select(list: Index, id: string | null, rule: RuleSetId) {
  rememberSelection(list, id, rule)
  observeArchive(id ? keyOf(id) : null)
  activateSheetArchive(id)
}

function writeVerifiedString(key: string, value: string) {
  localStorage.setItem(key, value)
  if (localStorage.getItem(key) !== value) throw new Error("存档写入失败")
}

export function setActiveCharacterId(id: string | null, requested?: RuleSetId) {
  flushPendingSheetSaves()
  const list = loadCharacterList()
  const item = list.characters.find(c => c.id === id)
  if (id && (!item || (requested && item.ruleSetId !== requested))) throw new Error("无法切换到此存档")
  commitStorage(indexKeys, () => select(list, id, requested ?? item?.ruleSetId ?? list.activeRuleSetId ?? "daggerheart"))
}

export function getActiveCharacterId(rule?: RuleSetId) {
  if (!rule) return localStorage.getItem(ACTIVE_CHARACTER_ID_KEY)
  const list = loadCharacterList()
  const id = list.activeCharacterIds?.[rule]
  return list.characters.some(c => c.id === id && c.ruleSetId === rule) ? id ?? null : null
}

export function getActiveCharacterRecord(): ActiveCharacterRecord {
  const ruleSetId = normalizeRuleSetId(loadCharacterList().activeRuleSetId)
  return { ruleSetId, characterId: getActiveCharacterId(ruleSetId) }
}

export function createNewCharacter(name: string, rule: RuleSetId = "daggerheart"): SheetData {
  return { ...createDefaultSheetData(rule), name: name || "新角色" }
}

// Compare only this archive's references on save. Scan the other archives
// only after a held image is actually detached, once the edit has committed.
const heldImages = new Map<string, Set<string>>()
function attachmentKeys(data: Partial<SheetData>) {
  const keys = new Set<string>()
  visitCards(data, card => {
    if (typeof card.packageImageKey === "string" && card.packageImageKey.startsWith("held:")) keys.add(card.packageImageKey)
  })
  return keys
}

function updateAttachments(id: string, data?: SheetData) {
  const before = heldImages.get(id)
  const current = data && attachmentKeys(data)
  if (current?.size) heldImages.set(id, current)
  else heldImages.delete(id)
  const removed = [...(before ?? [])].filter(key => !current?.has(key))
  if (removed.length) setTimeout(() => {
    void import("@/card/stores/package-transaction")
      .then(({ cleanupPackageImages }) => cleanupPackageImages(removed))
      .catch(error => console.warn("保留未确认归属的卡图", error))
  }, 0)
}

function writePayload(id: string, data: SheetData, item?: CharacterMetadata, lastModified = now()) {
  const record = { ...data, schemaVersion: CHARACTER_ARCHIVE_SCHEMA_VERSION,
    ruleSetId: normalizeRuleSetId(data.ruleSetId), archiveMeta: { ...item, lastModified } }
  delete record.includePageThreeInExport
  writeArchive(keyOf(id), record)
  updateAttachments(id, data)
  return lastModified
}

export function saveCharacterById(id: string, data: SheetData) {
  flushPendingSheetSaves(id)
  assertArchiveCurrent(keyOf(id))
  const list = readIndex() ?? emptyList()
  if (list.trash.some(c => c.id === id)) throw new Error("存档已在回收站")
  const item = list.characters.find(c => c.id === id)
  if (item && item.ruleSetId !== data.ruleSetId) throw new Error("无法跨规则写入")
  return commitStorage([keyOf(id), CHARACTER_LIST_KEY], () => {
    const stamp = writePayload(id, migrateSheetData(structuredClone(data)), item)
    if (item) {
      item.lastModified = stamp
      saveCharacterList(list)
    }
    return stamp
  })
}

// Only the payload changes while typing. Read the latest timestamps when opening management.
export function saveEditedCharacterById(id: string, data: SheetData) {
  const list = readIndex()
  if (!list) throw new Error("存档目录无效，请先导出当前角色")
  const item = list.characters.find(c => c.id === id)
  if (list.trash.some(c => c.id === id) || (item && item.ruleSetId !== data.ruleSetId) ||
      !item) {
    assertArchiveCurrent(keyOf(id))
    throw new Error("目标存档已变更")
  }
  return writePayload(id, data, item)
}

export function getRecentCharacters(rule: RuleSetId) {
  return getCharactersForRuleSet(rule).map(item => {
    try {
      const date = parseRecord(item.id)?.archiveMeta?.lastModified
      return date && date > item.lastModified ? { ...item, lastModified: date } : item
    } catch { return item }
  }).sort((a, b) => b.lastModified.localeCompare(a.lastModified))
}

export function loadCharacterDisplayNameById(id: string): string | null {
  try { return parseRecord(id)?.name?.trim() || null } catch { return null }
}

export function loadCharacterById(id: string): SheetData | null {
  flushPendingSheetSaves(id)
  return readCharacter(id)
}

function readCharacter(id: string): SheetData | null {
  try {
    const record = parseRecord(id)
    if (!record || record.archiveMeta?.deletedAt != null) return null
    heldImages.set(id, attachmentKeys(record))
    const { schemaVersion, archiveMeta, ...data } = record
    if (schemaVersion === CHARACTER_ARCHIVE_SCHEMA_VERSION && data.ruleSetId) {
      if (!validateSheetData(data)) return null
      hydrateImages(keyOf(id), data)
      return data
    }
    const item = loadCharacterList().characters.find(c => c.id === id)
    data.ruleSetId ??= item?.ruleSetId
    const migrated = migrateSheetData(data)
    if (!validateSheetData(migrated)) return null
    // Preserve inline data until image preparation has actually committed it.
    commitStorage([keyOf(id)], () => writeVerified(keyOf(id), {
      ...migrated, schemaVersion: CHARACTER_ARCHIVE_SCHEMA_VERSION, archiveMeta: item,
    }))
    hydrateImages(keyOf(id), migrated)
    return migrated
  } catch (error) {
    console.error("无法读取存档，保留原始数据", error)
    return null
  }
}

export interface RuleSetSwitchResult {
  ruleSetId: RuleSetId
  characterId: string
  characterData: SheetData
  created: boolean
}

function publish(list: Index, item: CharacterMetadata, data: SheetData, created: boolean): RuleSetSwitchResult {
  const id = item.id
  const rule = normalizeRuleSetId(item.ruleSetId)
  if (rule !== data.ruleSetId) throw new Error("请先切换到导入角色所属的规则")
  const key = keyOf(id)
  return commitStorage([key, ...roomKeys(id), ...indexKeys], () => {
    item.lastModified = writePayload(id, data, item)
    const saved = parseRecord(id)
    if (!saved || saved.name !== data.name || saved.ruleSetId !== rule) throw new Error("存档验证失败")
    for (const room of roomKeys(id)) localStorage.removeItem(room)
    select(list, id, rule)
    return { ruleSetId: rule, characterId: id, characterData: data, created }
  })
}

export function createArchive(name: string, rule: RuleSetId) {
  flushPendingSheetSaves()
  const list = loadCharacterList()
  const item = add(list, generateCharacterId(), name, rule)
  return publish(list, item, createNewCharacter("", rule), true)
}

export async function importArchive(name: string, data: SheetData, targetId?: string) {
  flushPendingSheetSaves()
  if (!validateSheetData(data)) throw new Error("角色结构无效")
  if (!targetId) checkSaveName(name)
  const id = targetId ?? generateCharacterId()
  if (targetId) assertArchiveCurrent(keyOf(targetId))
  const sourceId = getActiveCharacterId()
  const before = targetId ? localStorage.getItem(keyOf(id)) : null
  const raw = migrateSheetData(structuredClone(portableSheet(data)))
  return importCardImageAttachments(raw, candidate => stageImages(keyOf(id), candidate, () => {
    flushPendingSheetSaves()
    const list = loadCharacterList()
    if (sourceId !== getActiveCharacterId() || candidate.ruleSetId !== list.activeRuleSetId)
      throw new Error("当前角色或规则已变化，请重新导入")
    if (targetId && (targetId !== sourceId || before !== localStorage.getItem(keyOf(id))))
      throw new Error("目标存档已变化，请重新确认")
    const item = targetId ? list.characters.find(c => c.id === id) : add(list, id, name, candidate.ruleSetId)
    if (!item) throw new Error("找不到目标存档")
    if (before) heldImages.set(id, attachmentKeys(JSON.parse(before)))
    return publish(list, item, candidate, !targetId)
  }))
}

// Conflict recovery deliberately bypasses the stale queue. Only a successful
// publication advances the archive generation and invalidates the old snapshot.
export async function copyConflictedArchive(name: string, data: SheetData, unchanged: () => boolean) {
  const id = generateCharacterId()
  const copy = structuredClone(portableSheet(data))
  return stageImages(keyOf(id), copy, () => {
    if (!unchanged()) throw new Error("角色已变化，请重新另存")
    const list = loadCharacterList()
    return publish(list, add(list, id, name, copy.ruleSetId), copy, true)
  })
}

export async function reloadArchive(id: string, unchanged: () => boolean): Promise<RuleSetSwitchResult> {
  await prepareImages(CHARACTER_DATA_PREFIX)
  if (!unchanged()) throw new Error("角色已变化，请重新确认")
  const list = loadCharacterList()
  const item = list.characters.find(c => c.id === id) ?? list.characters.find(c => c.id === list.activeCharacterId)
  if (!item?.ruleSetId) throw new Error("存档已删除，请另存为新档")
  const data = readCharacter(item.id)
  const rule = item.ruleSetId
  if (!data || data.ruleSetId !== rule) throw new Error("无法读取最新存档，请先导出")
  commitStorage(indexKeys, () => select(list, item.id, rule))
  return { ruleSetId: rule, characterId: item.id, characterData: data, created: false }
}

export function switchToRuleSet(rule: RuleSetId): RuleSetSwitchResult {
  flushPendingSheetSaves()
  const id = getActiveCharacterId(rule) ?? getRecentCharacters(rule)[0]?.id
  if (!id) return createArchive("存档 1", rule)
  const data = loadCharacterById(id)
  if (!data || data.ruleSetId !== rule) throw new Error("存档读取失败，已保留原始数据")
  setActiveCharacterId(id, rule)
  return { ruleSetId: rule, characterId: id, characterData: data, created: false }
}

export function duplicateCharacter(id: string, _saveName: string) {
  const data = loadCharacterById(id)
  return data ? structuredClone(data) : null
}

function updateMeta(item: CharacterMetadata) {
  const record = parseRecord(item.id)
  if (!record) throw new Error("存档已损坏，保留原始数据")
  writeVerified(keyOf(item.id), { ...record, archiveMeta: item })
}

export function updateCharacterInMetadataList(id: string, updates: { saveName?: string }) {
  flushPendingSheetSaves(id)
  const list = loadCharacterList()
  const item = list.characters.find(c => c.id === id)
  if (!item || !updates.saveName?.trim()) throw new Error("请填写存档名")
  checkSaveName(updates.saveName)
  item.saveName = updates.saveName.trim()
  item.lastModified = now()
  commitStorage([keyOf(id), CHARACTER_LIST_KEY], () => {
    updateMeta(item)
    saveCharacterList(list)
  })
}

export function trashCharacter(id: string) {
  flushPendingSheetSaves()
  const list = loadCharacterList()
  const item = list.characters.find(c => c.id === id)
  if (!item?.ruleSetId) throw new Error("找不到存档")
  const rule = item.ruleSetId
  const next = list.characters.find(c => c.id !== id && c.ruleSetId === rule)
  if (!next) throw new Error("每套规则至少保留一个存档")
  const opened = observedArchiveKey()
  const active = opened ? opened === keyOf(id) : id === list.activeCharacterId
  const data = active ? loadCharacterById(next.id) : null
  if (active && (!data || data.ruleSetId !== rule)) throw new Error("备用存档读取失败")
  const deleted = { ...item, deletedAt: Date.now() }
  list.characters = list.characters.filter(c => c.id !== id)
  list.trash.push(deleted)
  if (list.activeCharacterIds?.[rule] === id) list.activeCharacterIds[rule] = next.id
  commitStorage([keyOf(id), ...indexKeys], () => {
    updateMeta(deleted)
    if (active) select(list, next.id, rule)
    else if (list.activeCharacterId === id) rememberSelection(list, next.id, rule)
    else saveCharacterList(list)
  })
  return data ? { characterId: next.id, characterData: data, ruleSetId: rule, created: false } : null
}

export function restoreCharacter(id: string) {
  const list = loadCharacterList()
  const item = list.trash.find(c => c.id === id)
  if (!item || Date.now() >= item.deletedAt + TRASH_TTL) throw new Error("已超过七天恢复期")
  const { deletedAt, ...restored } = item
  const rule = normalizeRuleSetId(item.ruleSetId)
  const added = add(list, id, item.saveName, rule)
  added.createdAt = restored.createdAt
  if (restored.cloudOriginId) added.cloudOriginId = restored.cloudOriginId
  list.trash = list.trash.filter(c => c.id !== id)
  commitStorage([keyOf(id), CHARACTER_LIST_KEY], () => {
    updateMeta(added)
    saveCharacterList(list)
  })
}

export function deleteCharacterById(id: string) {
  flushPendingSheetSaves(id)
  const list = readIndex() ?? emptyList()
  if (list.characters.some(c => c.id === id)) throw new Error("请先移入回收站")
  list.trash = list.trash.filter(c => c.id !== id)
  try { heldImages.set(id, attachmentKeys(parseRecord(id) ?? {})) }
  catch { /* Damaged trash can still be removed without guessing image ownership. */ }
  commitStorage([CHARACTER_LIST_KEY, ...roomKeys(id), keyOf(id)], () => {
    saveCharacterList(list)
    for (const room of roomKeys(id)) localStorage.removeItem(room)
    removeArchive(keyOf(id))
  })
  updateAttachments(id)
  deactivateSheetArchive(id)
  return true
}

export function purgeExpiredCharacters() {
  const expired = loadCharacterList().trash.filter(item => Date.now() >= item.deletedAt + TRASH_TTL)
  for (const item of expired) deleteCharacterById(item.id)
  return expired.length
}

function payloadIds() {
  const ids: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key?.startsWith(CHARACTER_DATA_PREFIX) && key !== CHARACTER_LIST_KEY && key.length > CHARACTER_DATA_PREFIX.length)
      ids.push(key.slice(CHARACTER_DATA_PREFIX.length))
  }
  return ids
}

export function recoverCharacterListFromDataKeys(): Index | null {
  const list = emptyList()
  const active = localStorage.getItem(ACTIVE_CHARACTER_ID_KEY)
  const ids = payloadIds().sort((a, b) => a === active ? -1 : b === active ? 1 : 0)
  for (const id of ids) {
    let record
    try { record = parseRecord(id) } catch { continue }
    if (!record) continue
    try {
      const current = record.schemaVersion === CHARACTER_ARCHIVE_SCHEMA_VERSION
      if (!validateSheetData(current ? record : migrateSheetData(record))) continue
    } catch { continue }
    const meta = record.archiveMeta
    const rule = normalizeRuleSetId(record.ruleSetId)
    const count = list.characters.filter(c => c.ruleSetId === rule).length
    const entry = metadata(id, typeof meta?.saveName === "string" ? meta.saveName : record.name || "恢复的存档", rule, count)
    if (typeof meta?.lastModified === "string") entry.lastModified = meta.lastModified
    if (typeof meta?.cloudOriginId === "string" && meta.cloudOriginId) entry.cloudOriginId = meta.cloudOriginId
    if (typeof meta?.createdAt === "string") entry.createdAt = meta.createdAt
    if (meta?.deletedAt != null) {
      if (Number.isFinite(meta.deletedAt)) list.trash.push({ ...entry, deletedAt: meta.deletedAt })
    } else if (count < MAX_CHARACTERS) {
      list.characters.push(entry)
      list.activeCharacterIds![rule] ??= id
    }
  }
  if (!list.characters.length && !list.trash.length) return null
  const first = list.characters[0]
  commitStorage(indexKeys, () => select(list, first?.id ?? null, first?.ruleSetId ?? "daggerheart"))
  return list
}

export function migrateToMultiCharacterStorage() {
  let list = readIndex()
  if (!list || (!list.characters.length && !list.trash.length)) {
    list = recoverCharacterListFromDataKeys() ?? list
  }
  if (!list) {
    if (localStorage.getItem(CHARACTER_LIST_KEY) || payloadIds().length)
      throw new Error("没有可读取的存档，原记录已保留")
    createArchive("存档 1", "daggerheart")
  }
  purgeExpiredCharacters()
  return prepareImages(CHARACTER_DATA_PREFIX)
}

export function safeCleanupForTesting() {
  observeArchive(null)
  activateSheetArchive(null)
  for (const key of [...indexKeys, ...payloadIds().map(keyOf)]) localStorage.removeItem(key)
}
