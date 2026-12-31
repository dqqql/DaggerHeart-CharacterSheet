import { useState, useEffect, useCallback } from "react"
import { useSheetStore } from "@/lib/sheet-store"
import {
  copyConflictedArchive, reloadArchive, migrateToMultiCharacterStorage, loadCharacterList, loadCharacterById,
  saveCharacterById, saveEditedCharacterById, setActiveCharacterId, getActiveCharacterRecord,
  updateCharacterInMetadataList, switchToRuleSet, trashCharacter, restoreCharacter,
  deleteCharacterById, purgeExpiredCharacters, getRecentCharacters, createArchive, importArchive,
  CHARACTER_DATA_PREFIX, type RuleSetSwitchResult,
} from "@/lib/multi-character-storage"
import type { CharacterMetadata, RuleSetId, SheetData } from "@/lib/sheet-data"
import { useTextModeStore } from "@/lib/text-mode-store"
import { flushPendingSheetSaves } from "@/lib/sheet-auto-save-bridge"
import { assertArchiveCurrent } from "@/character/storage/commit"
import { reportFailure, reportLoaded } from "@/character/storage/save-state"
import { assertImagesSaved, warmArchiveImages } from "@/character/storage/images"
import { showFadeNotification } from "@/components/ui/fade-notification"
import { CLOUD_APPLIED } from "@/character/cloud/events"

interface UseCharacterManagementProps {
  isClient: boolean
  setCurrentTabValue: (value: string) => void
}

function message(error: unknown) {
  if (error instanceof Error && error.name === "QuotaExceededError") return "存储空间不足，操作已取消"
  return error instanceof Error ? error.message : "存档操作失败"
}

function failed(error: unknown) {
  showFadeNotification({ message: message(error), type: "error" })
  return false
}

export function useCharacterManagement({ isClient, setCurrentTabValue }: UseCharacterManagementProps) {
  const replaceSheetData = useSheetStore(state => state.replaceSheetData)
  const [currentCharacterId, setCurrentCharacterId] = useState<string | null>(null)
  const [activeRuleSetId, setActiveRuleSetId] = useState<RuleSetId>("daggerheart")
  const [characterList, setCharacterList] = useState<CharacterMetadata[]>([])
  const [trash, setTrash] = useState<(CharacterMetadata & { deletedAt: number })[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState("")

  function refresh(rule = activeRuleSetId) {
    const list = loadCharacterList()
    setCharacterList(list.characters.filter(c => c.ruleSetId === rule))
    setTrash(list.trash.filter(c => c.ruleSetId === rule))
  }

  function show(result: RuleSetSwitchResult) {
    replaceSheetData(result.characterData)
    setActiveRuleSetId(result.ruleSetId)
    setCurrentCharacterId(result.characterId)
    useTextModeStore.getState().setRuleSet(result.ruleSetId)
    refresh(result.ruleSetId)
    reportLoaded()
  }

  function flush() {
    flushPendingSheetSaves()
    if (currentCharacterId) assertImagesSaved(CHARACTER_DATA_PREFIX + currentCharacterId)
  }

  useEffect(() => {
    const reload = () => {
      try { show(switchToRuleSet(getActiveCharacterRecord().ruleSetId)) }
      catch (error) { failed(error) }
    }
    window.addEventListener(CLOUD_APPLIED, reload)
    return () => window.removeEventListener(CLOUD_APPLIED, reload)
  }, [])

  useEffect(() => {
    if (!isClient) return
    let cancelled = false
    async function initialize() {
      try {
        const migration = migrateToMultiCharacterStorage()
        if (migration) await migration
        if (cancelled) return
        const { ruleSetId } = getActiveCharacterRecord()
        show(switchToRuleSet(ruleSetId))
      } catch (error) {
        if (!cancelled) setLoadError(message(error))
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    void initialize()
    return () => { cancelled = true }
  }, [isClient])

  useEffect(() => {
    if (!isClient || isLoading || loadError) return
    const cleanup = () => {
      try { if (purgeExpiredCharacters()) refresh() } catch (error) { failed(error) }
    }
    const timer = window.setInterval(cleanup, 60_000)
    window.addEventListener("focus", cleanup)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", cleanup)
    }
  }, [activeRuleSetId, isClient, isLoading, loadError])

  useEffect(() => {
    if (!currentCharacterId) return
    const key = CHARACTER_DATA_PREFIX + currentCharacterId
    const check = (event?: StorageEvent) => {
      if (event?.key?.startsWith(CHARACTER_DATA_PREFIX) && event.newValue?.includes('"imageAssets"')) {
        void warmArchiveImages(event.key).catch(error => console.warn("本机图片暂时无法读取", error))
      }
      if (event?.key && event.key !== key) return
      try { assertArchiveCurrent(key) } catch (error) { reportFailure(error) }
    }
    window.addEventListener("storage", check)
    check()
    return () => window.removeEventListener("storage", check)
  }, [currentCharacterId])

  async function recoverConflict(copy: boolean) {
    if (!currentCharacterId) return
    const snapshot = useSheetStore.getState().sheetData
    const unchanged = () => useSheetStore.getState().sheetData === snapshot
    try {
      const result = copy
        ? await copyConflictedArchive((snapshot.name || "角色") + "（副本）", snapshot, unchanged)
        : await reloadArchive(currentCharacterId, unchanged)
      show(result)
    } catch (error) { failed(error) }
  }

  function switchToCharacter(id: string) {
    try {
      flush()
      const data = loadCharacterById(id)
      if (!data || data.ruleSetId !== activeRuleSetId) throw new Error("角色读取失败，已保留当前角色")
      setActiveCharacterId(id, activeRuleSetId)
      replaceSheetData(data)
      setCurrentCharacterId(id)
      reportLoaded()
      return true
    } catch (error) { return failed(error) }
  }

  function createNewCharacterHandler(name: string) {
    try {
      flush()
      show(createArchive(name, activeRuleSetId))
      return true
    } catch (error) { return failed(error) }
  }

  function deleteCharacterHandler(id: string) {
    try {
      flush()
      const next = trashCharacter(id)
      if (next) show(next)
      else refresh()
      return true
    } catch (error) { return failed(error) }
  }

  function manageTrash(id: string, permanent = false) {
    try {
      flush()
      if (permanent) deleteCharacterById(id)
      else restoreCharacter(id)
      refresh()
      return true
    } catch (error) { return failed(error) }
  }

  async function importCharacter(name: string, data: SheetData, overwrite?: string) {
    flush()
    show(await importArchive(name, data, overwrite))
    setCurrentTabValue("page1")
  }

  async function duplicateCharacterHandler(id: string, name: string) {
    try {
      flush()
      await warmArchiveImages(CHARACTER_DATA_PREFIX + id)
      const data = loadCharacterById(id)
      if (!data) throw new Error("源存档读取失败")
      await importCharacter(name, data)
      return true
    } catch (error) { return failed(error) }
  }

  function switchRuleSetHandler(rule: RuleSetId) {
    try {
      flush()
      show(switchToRuleSet(rule))
      setCurrentTabValue("page1")
      return true
    } catch (error) { return failed(error) }
  }

  function renameCharacterHandler(id: string, saveName: string) {
    try {
      updateCharacterInMetadataList(id, { saveName })
      refresh()
      return true
    } catch (error) { return failed(error) }
  }

  function refreshManagement() {
    try {
      flushPendingSheetSaves()
      purgeExpiredCharacters()
      setCharacterList(getRecentCharacters(activeRuleSetId))
      setTrash(loadCharacterList().trash.filter(c => c.ruleSetId === activeRuleSetId))
    } catch (error) { failed(error) }
  }

  function handleQuickCreateArchive() {
    const name = prompt("请输入存档名称", "存档 " + (characterList.length + 1))?.trim()
    if (name && createNewCharacterHandler(name)) setCurrentTabValue("page1")
  }

  const persistCharacterData = useCallback((id: string, data: SheetData, isEdit = false) =>
    isEdit ? saveEditedCharacterById(id, data) : saveCharacterById(id, data), [])

  return {
    currentCharacterId, activeRuleSetId, characterList, isLoading, loadError, trash,
    switchToCharacter, switchRuleSetHandler, createNewCharacterHandler, deleteCharacterHandler,
    duplicateCharacterHandler, renameCharacterHandler, handleQuickCreateArchive, persistCharacterData,
    manageTrash, refreshManagement, importCharacter, recoverConflict,
  }
}
