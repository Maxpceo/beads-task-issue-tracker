import { readonly, ref } from 'vue'
import { initializeCli } from '~/utils/bd-api'

const ready = ref(false)
const checking = ref(false)
const confirmationRequired = ref(false)
const error = ref<'saveFailed' | 'unavailable' | 'initFailed' | null>(null)
const catalogPath = ref<string | null>(null)

/** CLI admission precedes page setup. Catalogs also wait for project migration checks. */
export function useCliClient() {
  async function init(confirmBd = false) {
    if (checking.value || ready.value) return
    checking.value = true
    error.value = null
    try {
      const status = await initializeCli(confirmBd)
      if (status === 'ready') {
        ready.value = true
        confirmationRequired.value = false
      } else if (status === 'confirmationRequired') {
        confirmationRequired.value = true
      } else {
        error.value = 'initFailed'
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      error.value = message.startsWith('BD_SAVE_FAILED') ? 'saveFailed'
        : message === 'BD_UNAVAILABLE' ? 'unavailable' : 'initFailed'
    } finally {
      checking.value = false
    }
  }

  function setCatalogPath(path: string | null) {
    catalogPath.value = ready.value ? path : null
  }

  return {
    ready: readonly(ready), checking: readonly(checking), error: readonly(error),
    confirmationRequired: readonly(confirmationRequired), catalogPath: readonly(catalogPath),
    init, setCatalogPath,
  }
}
