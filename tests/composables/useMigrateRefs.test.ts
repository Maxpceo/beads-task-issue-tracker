import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ref, readonly } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { attachmentFolderConflict, useAttachments } from '~/composables/useAttachments'
import { bdCheckRefsMigration, bdMigrateRefs } from '~/utils/bd-api'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('~/utils/bd-api', () => ({ bdCheckRefsMigration: vi.fn(), bdMigrateRefs: vi.fn(), logFrontend: vi.fn(async () => {}) }))
afterEach(() => vi.unstubAllGlobals())

beforeEach(() => {
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('useI18n', () => ({ t: (key: string, params?: { path: string }) => params ? `${key}: ${params.path}` : key }))
  vi.stubGlobal('readonly', readonly)
  vi.stubGlobal('useAttachments', useAttachments)
  vi.stubGlobal('useBeadsPath', () => ({ beadsPath: ref('/tmp/project') }))
})

it('requires separate consent, reports failure and refreshes cached attachment paths after a move', async () => {
  const { useMigrateRefs } = await import('~/composables/useMigrateRefs')
  const migration = useMigrateRefs()
  vi.mocked(bdCheckRefsMigration).mockResolvedValue({ needsMigration: true, refCount: 2, folderCount: 1 })
  await migration.checkProject()
  expect(migration.folderCount.value).toBe(1)
  expect(migration.refCount.value).toBe(2)
  migration.dismiss()
  expect(await migration.migrate()).toBe(false)
  expect(bdMigrateRefs).not.toHaveBeenCalled()
  await migration.checkProject()
  vi.mocked(bdMigrateRefs).mockRejectedValueOnce('conflict').mockResolvedValueOnce({ success: true, refsUpdated: 2 })
  expect(await migration.migrate()).toBe(false)
  expect(migration.migrateError.value).toBe('conflict')
  expect(migration.needsMigration.value).toBe(true)
  const { listAttachments } = useAttachments()
  vi.mocked(invoke).mockResolvedValueOnce([{ fileType: 'markdown', path: 'demo-1/a.md' }])
    .mockResolvedValueOnce([{ fileType: 'markdown', path: '1/a.md' }])
  expect((await listAttachments('demo-1')).markdown[0]?.path).toBe('demo-1/a.md')
  expect(await migration.migrate()).toBe(true)
  expect((await listAttachments('demo-1')).markdown[0]?.path).toBe('1/a.md')
})

it('does not present conflicting attachment folders as an empty list', async () => {
  const message = 'Conflicting attachment folders: demo-xyz and xyz'
  vi.mocked(invoke).mockRejectedValueOnce(message)
  await expect(useAttachments().listAttachments('demo-xyz')).rejects.toBe(message)
  expect(attachmentFolderConflict(new Error(message))).toEqual({ full: 'demo-xyz', short: 'xyz' })
})

it('translates migration errors without changing folder paths or system details', async () => {
  const { useMigrateRefs } = await import('~/composables/useMigrateRefs')
  const migration = useMigrateRefs()
  vi.mocked(bdCheckRefsMigration).mockRejectedValueOnce(new Error('Invalid attachment migration marker'))
  await migration.checkProject()
  expect(migration.migrateError.value).toBe('page.dialogs.attachmentRefs.invalidMarker')
  vi.mocked(bdCheckRefsMigration).mockResolvedValueOnce({ needsMigration: true, refCount: 0, folderCount: 1 })
  await migration.checkProject()
  for (const [message, expected] of [
    ['Conflicting attachment folder: /tmp/A: B/abc', 'page.dialogs.attachmentRefs.conflict: /tmp/A: B/abc'],
    ['No pending attachment migration', 'page.dialogs.attachmentRefs.noPending'],
    ['Permission denied (os error 13)', 'Permission denied (os error 13)'],
  ]) {
    vi.mocked(bdMigrateRefs).mockRejectedValueOnce(message)
    expect(await migration.migrate()).toBe(false)
    expect(migration.migrateError.value).toBe(expected)
  }
  migration.dismiss()
})
