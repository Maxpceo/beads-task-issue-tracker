import { afterEach, expect, it, vi } from 'vitest'
import { readonly, ref } from 'vue'
import { bdSync } from '~/utils/bd-api'

vi.mock('~/utils/bd-api', () => ({ bdSync: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('useSyncStatus distinguishes a skipped sync from success and refusal', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('readonly', readonly)
  vi.stubGlobal('useBeadsPath', () => ({ beadsPath: ref('/project') }))
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  const { useSyncStatus } = await import('~/composables/useSyncStatus')
  const sync = useSyncStatus()

  vi.mocked(bdSync).mockResolvedValueOnce('synced')
  await sync.forceSync()
  expect(sync.lastSyncSuccess.value).toBe(true)
  expect(sync.syncMessage.value).toBe('layout.debug.synced')

  vi.mocked(bdSync).mockResolvedValueOnce('skipped')
  await sync.forceSync()
  expect(sync.lastSyncSuccess.value).toBe(false)
  expect(sync.syncMessage.value).toBe('layout.debug.syncSkipped')
  expect(sync.showErrorDialog.value).toBe(false)
  vi.advanceTimersByTime(3000)
  expect(sync.syncMessage.value).toBeNull()

  vi.mocked(bdSync).mockRejectedValueOnce('SYNC_CLI_UNKNOWN')
  await sync.forceSync()
  expect(sync.lastSyncError.value).toBe('layout.debug.syncCliUnknown')
  expect(sync.showErrorDialog.value).toBe(true)
  sync.closeErrorDialog()

  vi.mocked(bdSync).mockRejectedValueOnce('refused')
  await sync.forceSync()
  expect(sync.lastSyncSuccess.value).toBe(false)
  expect(sync.lastSyncError.value).toBe('refused')
  expect(sync.showErrorDialog.value).toBe(true)
})
