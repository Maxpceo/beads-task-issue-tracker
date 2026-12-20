import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { bdCheckNeedsMigration, bdList, bdPollData } from '~/utils/bd-api'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
})
afterEach(() => vi.unstubAllGlobals())

it('does not open a project or fall back to HTTP without desktop IPC', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('$fetch', fetch)
  const { useCliClient } = await import('~/composables/useCliClient')
  const cli = useCliClient()
  await cli.init()
  expect(cli.ready.value).toBe(false)
  expect(cli.error.value).toBe('initFailed')
  await expect(bdList()).rejects.toThrow('IPC_UNAVAILABLE')
  await expect(bdPollData()).rejects.toThrow('IPC_UNAVAILABLE')
  await expect(bdCheckNeedsMigration()).rejects.toThrow('IPC_UNAVAILABLE')
  expect(fetch).not.toHaveBeenCalled()
})

it('waits for explicit confirmation and a successful save, including retries', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  vi.mocked(invoke).mockResolvedValueOnce('confirmationRequired')
    .mockRejectedValueOnce('BD_UNAVAILABLE').mockRejectedValueOnce('BD_SAVE_FAILED: denied')
    .mockResolvedValueOnce('ready')
  const { useCliClient } = await import('~/composables/useCliClient')
  const cli = useCliClient()
  await cli.init()
  expect(invoke).toHaveBeenCalledWith('initialize_cli', { confirmBd: false })
  expect(cli.confirmationRequired.value).toBe(true)
  for (const failure of ['unavailable', 'saveFailed']) {
    await cli.init(true)
    cli.setCatalogPath('/tmp/project')
    expect(cli.catalogPath.value).toBeNull()
    expect(cli.error.value).toBe(failure)
    expect(cli.ready.value).toBe(false)
    expect(cli.confirmationRequired.value).toBe(true)
  }
  await cli.init(true)
  expect(invoke).toHaveBeenLastCalledWith('initialize_cli', { confirmBd: true })
  expect(cli.ready.value).toBe(true)
  expect(cli.catalogPath.value).toBeNull()
})
