"use client"

import { useRef, useState, type ChangeEvent, type CompositionEvent } from "react"

export function useComposedInput(value: string, onValueChange: (value: string) => void) {
  const composing = useRef(false)
  const [draft, setDraft] = useState<string>()

  return {
    value: draft ?? value,
    onChange(event: ChangeEvent<HTMLInputElement>) {
      const next = event.currentTarget.value
      if (composing.current) {
        setDraft(next)
      } else {
        onValueChange(next)
      }
    },
    onCompositionStart(event: CompositionEvent<HTMLInputElement>) {
      composing.current = true
      setDraft(event.currentTarget.value)
    },
    onCompositionEnd(event: CompositionEvent<HTMLInputElement>) {
      composing.current = false
      setDraft(undefined)
      onValueChange(event.currentTarget.value)
    },
  }
}
