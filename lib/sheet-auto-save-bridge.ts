import { ArchiveConflict } from "@/character/storage/commit"
import { reportSaving, reportFailure, trackSave } from "@/character/storage/save-state"
import { assertImagesSaved, flushImageWrites } from "@/character/storage/images"
import type { SheetData } from "@/lib/sheet-data"

interface SheetAutoSaveState {
  sheetData: SheetData
  sheetDataGeneration: number
}

interface SheetStoreSubscription {
  getState: () => SheetAutoSaveState
  subscribe: (
    listener: (
      state: SheetAutoSaveState,
      previousState: SheetAutoSaveState,
    ) => void,
  ) => () => void
}

let activeArchive: { characterId: string | null; generation: number } = {
  characterId: null,
  generation: 0,
}

const pendingQueues = new Set<(characterId?: string) => void>()

export function flushPendingSheetSaves(characterId?: string): void {
  pendingQueues.forEach(flush => flush(characterId))
}

export function activateSheetArchive(characterId: string | null): void {
  activeArchive = { characterId, generation: activeArchive.generation + 1 }
}

export function deactivateSheetArchive(characterId: string): void {
  if (activeArchive.characterId === characterId) {
    activateSheetArchive(null)
  }
}

interface SheetAutoSaveBridgeOptions {
  store: SheetStoreSubscription
  shouldSave?: () => boolean
  save: (characterId: string, sheetData: SheetData, isReplacement: boolean) => void
  delay?: number
  onError?: (error: unknown, characterId: string) => void
}

export function subscribeToSheetAutoSave({
  store,
  shouldSave = () => true,
  save,
  delay = 300,
  onError,
}: SheetAutoSaveBridgeOptions): () => void {
  let observedArchiveGeneration = activeArchive.generation
  let timeout: ReturnType<typeof setTimeout> | undefined
  let pending: {
    characterId: string
    archiveGeneration: number
    sheetGeneration: number
    data: SheetData
    isReplacement: boolean
  } | undefined

  const cancelTimer = () => {
    if (timeout !== undefined) {
      clearTimeout(timeout)
      timeout = undefined
    }
  }

  const flush = (characterId?: string) => {
    if (!pending || (characterId !== undefined && pending.characterId !== characterId)) {
      return
    }
    cancelTimer()
    const snapshot = pending
    pending = undefined
    if (
      snapshot.characterId !== activeArchive.characterId ||
      snapshot.archiveGeneration !== activeArchive.generation ||
      snapshot.sheetGeneration !== store.getState().sheetDataGeneration
    ) {
      return
    }

    try {
      save(snapshot.characterId, snapshot.data, snapshot.isReplacement)
      trackSave(flushImageWrites(), () => assertImagesSaved("p10_character_" + snapshot.characterId))
    } catch (error) {
      reportFailure(error)
      pending ??= snapshot
      if (!(error instanceof ArchiveConflict)) onError?.(error, snapshot.characterId)
      throw error
    }
  }

  const flushOnEvent = () => {
    try {
      flush()
    } catch {
      // Keep the snapshot for a later flush. The failed write has already been reported.
    }
  }

  const flushWhenHidden = () => {
    if (document.visibilityState === "hidden") {
      flushOnEvent()
    }
  }

  const unsubscribe = store.subscribe((state, previousState) => {
    const isReplacement = state.sheetDataGeneration !== previousState.sheetDataGeneration
    const archiveChanged = observedArchiveGeneration !== activeArchive.generation
    if (isReplacement) {
      observedArchiveGeneration = activeArchive.generation
    }
    if (
      archiveChanged ||
      state.sheetData === previousState.sheetData ||
      !shouldSave() ||
      !activeArchive.characterId
    ) {
      return
    }

    reportSaving()
    pending = {
      characterId: activeArchive.characterId,
      archiveGeneration: activeArchive.generation,
      sheetGeneration: state.sheetDataGeneration,
      data: state.sheetData,
      isReplacement: isReplacement || (pending?.isReplacement ?? false),
    }
    cancelTimer()

    // A replacement in the same archive is an import. Switches advance the archive
    // generation before replacing the sheet, so loading a different save skips this write.
    // Start the asynchronous image transaction immediately, before pagehide.
    const imageChanged = state.sheetData.characterImage !== previousState.sheetData.characterImage ||
      state.sheetData.companionImage !== previousState.sheetData.companionImage
    if (isReplacement || imageChanged) {
      flushOnEvent()
    } else {
      timeout = setTimeout(flushOnEvent, delay)
    }
  })

  pendingQueues.add(flush)
  document.addEventListener("visibilitychange", flushWhenHidden)
  window.addEventListener("pagehide", flushOnEvent)
  window.addEventListener("beforeunload", flushOnEvent)
  window.addEventListener("beforeprint", flushOnEvent)

  return () => {
    unsubscribe()
    flushOnEvent()
    pendingQueues.delete(flush)
    document.removeEventListener("visibilitychange", flushWhenHidden)
    window.removeEventListener("pagehide", flushOnEvent)
    window.removeEventListener("beforeunload", flushOnEvent)
    window.removeEventListener("beforeprint", flushOnEvent)
  }
}
