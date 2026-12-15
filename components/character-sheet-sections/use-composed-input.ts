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

/** Defer parsing expressions (and any resulting resource truncation) until
 * the complete value is committed, rather than interpreting "1" in "12". */
export function useExpressionInput(value: string, commit: (value: string) => void) {
  const [pending, setPending] = useState<string>()
  const input = useComposedInput(pending ?? value, setPending)
  return {
    ...input,
    onBlur() {
      if (pending !== undefined && pending !== value) commit(pending)
      setPending(undefined)
    },
    onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return
      if (e.key === "Enter") e.currentTarget.blur()
      if (e.key === "Escape") setPending(undefined)
    },
  }
}
