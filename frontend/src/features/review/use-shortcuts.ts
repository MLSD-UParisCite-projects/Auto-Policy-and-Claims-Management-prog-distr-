import { useEffect, useRef } from 'react'

export type ShortcutMap = Record<string, (event: KeyboardEvent) => void>

const TYPING = 'input, textarea, select, [contenteditable="true"], [role="combobox"], [role="listbox"]'
const OVERLAY = '[role="dialog"], [role="alertdialog"], [role="menu"]'

export function keyOf(event: KeyboardEvent): string {
  if (event.key === '?' || (event.key === '/' && event.shiftKey)) return '?'
  return event.key.length === 1 ? event.key.toLowerCase() : event.key
}

export function useShortcuts(map: ShortcutMap, enabled = true) {
  const current = useRef(map)
  useEffect(() => {
    current.current = map
  })

  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest(TYPING) || document.querySelector(OVERLAY)) return
      const key = keyOf(event)
      if (key === 'Enter' && target?.closest('a, button, [role="button"]')) return
      const handler = current.current[key]
      if (!handler) return
      event.preventDefault()
      handler(event)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
