"use client"

import { useEffect, useRef } from "react"
import type { SheetData } from "@/lib/sheet-data"
import { subscribeToSheetAutoSave } from "@/lib/sheet-auto-save-bridge"
import { useSheetStore } from "@/lib/sheet-store"

interface UseSheetAutoSaveOptions {
  currentCharacterId: string | null
  isLoading: boolean
  persistCharacterData: (characterId: string, data: SheetData, isEdit?: boolean) => void
}

export function useSheetAutoSave({
  isLoading,
  persistCharacterData,
}: UseSheetAutoSaveOptions) {
  const isLoadingRef = useRef(isLoading)
  const persistCharacterDataRef = useRef(persistCharacterData)

  isLoadingRef.current = isLoading
  persistCharacterDataRef.current = persistCharacterData

  useEffect(() => subscribeToSheetAutoSave({
    store: useSheetStore,
    shouldSave: () => !isLoadingRef.current,
    save: (characterId, sheetData, isReplacement) =>
      persistCharacterDataRef.current(characterId, sheetData, !isReplacement),
    onError: (error, characterId) => {
      console.error(`[App] Error auto-saving character ${characterId}:`, error)
    },
  }), [])
}
