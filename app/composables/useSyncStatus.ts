import { bdSync } from '~/utils/bd-api'

// Shared state across all components
const lastSyncError = ref<string | null>(null)
const lastSyncSuccess = ref(false)
const isSyncing = ref(false)
const syncMessage = ref<string | null>(null)
const showErrorDialog = ref(false)

let messageTimeout: ReturnType<typeof setTimeout> | null = null

function showSyncMessage(message: string) {
  syncMessage.value = message
  if (messageTimeout) clearTimeout(messageTimeout)
  messageTimeout = setTimeout(() => {
    syncMessage.value = null
  }, 3000)
}

export function useSyncStatus() {
  const { beadsPath } = useBeadsPath()
  const { t } = useI18n()

  const forceSync = async () => {
    if (isSyncing.value) return

    isSyncing.value = true
    lastSyncError.value = null
    lastSyncSuccess.value = false
    syncMessage.value = null

    try {
      const outcome = await bdSync(beadsPath.value || undefined)
      if (outcome !== 'skipped' && outcome !== 'synced') throw new Error(t('layout.debug.syncUnknown'))
      lastSyncSuccess.value = outcome === 'synced'
      showSyncMessage(outcome === 'synced' ? t('layout.debug.synced') : t('layout.debug.syncSkipped'))
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      lastSyncError.value = message === 'SYNC_CLI_UNKNOWN' ? t('layout.debug.syncCliUnknown') : message
      showErrorDialog.value = true
    } finally {
      isSyncing.value = false
    }
  }

  const closeErrorDialog = () => {
    showErrorDialog.value = false
  }

  return {
    lastSyncError: readonly(lastSyncError),
    lastSyncSuccess: readonly(lastSyncSuccess),
    isSyncing: readonly(isSyncing),
    syncMessage: readonly(syncMessage),
    showErrorDialog,
    forceSync,
    closeErrorDialog,
  }
}
