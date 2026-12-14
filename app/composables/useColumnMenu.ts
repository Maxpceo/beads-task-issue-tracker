import { ref } from 'vue'
import { onClickOutside, onKeyStroke } from '@vueuse/core'

/** Attach menuRef to the DOM wrapper shared by the trigger and the column panel. */
export function useColumnMenu() {
  const menuRef = ref<HTMLElement | null>(null)
  const isOpen = ref(false)

  onClickOutside(menuRef, () => {
    isOpen.value = false
  })

  onKeyStroke('Escape', (event) => {
    if (!isOpen.value || event.defaultPrevented || event.isComposing) return
    isOpen.value = false
    const menu = menuRef.value
    if (menu?.contains(document.activeElement)) {
      menu.querySelector<HTMLButtonElement>('button[aria-expanded]')?.focus()
    }
  })

  return { isOpen, menuRef }
}
