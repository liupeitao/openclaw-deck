import { useEffect, type RefObject } from 'react'

// Dialogs can be nested and removing a filtered row can temporarily return focus to <body>.
// Listen at the document only for the lifetime of the dialog, and only handle its own events.
export function useSearchRouting(ref: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const dialog = ref.current!
    function route(event: KeyboardEvent) {
      if (event.defaultPrevented || !dialog.open) return
      const target = event.target instanceof HTMLElement ? event.target : null
      const owner = target?.closest('dialog')
      if (owner ? owner !== dialog : [...document.querySelectorAll('dialog[open]')].at(-1) !== dialog) return
      const box = dialog.querySelector<HTMLInputElement>('input[data-search]:enabled:not([readonly])')
      if (!box || box.closest('dialog') !== dialog) return
      if (
        target !== box &&
        target?.closest('input:not([readonly]),textarea,[contenteditable],[role="textbox"]')
      )
        return
      const cmd = event.ctrlKey || event.metaKey
      const key = event.key
      if (cmd && !event.altKey && !event.shiftKey && ['f', 'k'].includes(key.toLowerCase())) {
        if (event.isComposing || event.keyCode === 229) return
        event.preventDefault()
        event.stopPropagation()
        box.focus({ preventScroll: true })
        box.select()
        return
      }
      if (target === box || target?.closest('select,input[readonly]')) return
      const paste =
        (cmd && !event.altKey && key.toLowerCase() === 'v') || (event.shiftKey && key === 'Insert')
      const composing = event.keyCode === 229 || event.isComposing || key === 'Process' || key === 'Dead'
      if (!paste && (cmd || event.altKey) && !event.getModifierState('AltGraph')) return
      if (!paste && !composing && key !== 'Backspace' && Array.from(key).length !== 1) return
      // Space on a real button is still its native activation key.
      if (key === ' ' && target?.closest('button')) return
      if (!box.getClientRects().length) return
      // The browser inserts the original keystroke (or IME text) once, keeping native undo and paste.
      event.stopPropagation()
      box.focus({ preventScroll: true })
      box.setSelectionRange(box.value.length, box.value.length)
    }
    document.addEventListener('keydown', route, true)
    return () => document.removeEventListener('keydown', route, true)
  }, [ref])
}
