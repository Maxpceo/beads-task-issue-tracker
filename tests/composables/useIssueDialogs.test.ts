import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string, values?: object) => [key, values] }) }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('~/utils/bd-api', () => ({}))

type IssueLabel = { id: string; title: string; type?: string }

async function setup(list: IssueLabel[] = [], fresh: IssueLabel | null = null) {
  vi.resetModules()
  const selectedIssue = ref<IssueLabel | null>({ id: 'demo-1', title: 'Selected' })
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useBeadsPath', () => ({ beadsPath: ref('/tmp/demo') }))
  vi.stubGlobal('useAttachments', () => ({ clearCache: vi.fn() }))
  const fetchStats = vi.fn().mockResolvedValue(undefined)
  const closeIssue = vi.fn()
  const error = vi.fn()
  const warning = vi.fn()
  const issueError = ref<string | null>(null)
  const addDependency = vi.fn().mockResolvedValue(true)
  const removeDependency = vi.fn().mockResolvedValue(true)
  const success = vi.fn()
  vi.stubGlobal('useNotification', () => ({ success, error, warning }))
  vi.stubGlobal('useIssues', () => ({
    dashboard: { fetchStats },
    closeIssue,
    error: issueError,
    addDependency,
    removeDependency,
    selectedIssue,
    issues: ref(list),
    filteredIssues: ref(list),
    async fetchIssue() {
      selectedIssue.value = fresh
      return fresh
    },
  }))
  const { useIssueDialogs } = await import('~/composables/useIssueDialogs')
  return { dialogs: useIssueDialogs(), selectedIssue, fetchStats, addDependency, removeDependency, success, closeIssue, error, warning, issueError }
}

afterEach(() => vi.unstubAllGlobals())

it('refreshes Ready after adding and removing a blocker, but not after a refusal', async () => {
  const { dialogs, fetchStats, addDependency, removeDependency, success } = await setup()
  dialogs.openAddBlockerDialog('demo-1')
  dialogs.addBlockerSelectedTarget.value = 'demo-2'
  addDependency.mockResolvedValueOnce(false)
  await dialogs.handleAddBlocker()
  expect(fetchStats).not.toHaveBeenCalled()
  expect(success).not.toHaveBeenCalled()
  await dialogs.handleAddBlocker()
  expect(fetchStats).toHaveBeenCalledTimes(1)
  dialogs.confirmRemoveDependency('demo-1', 'demo-2')
  await dialogs.handleRemoveDependency()
  expect(removeDependency).toHaveBeenCalledWith('demo-1', 'demo-2')
  expect(fetchStats).toHaveBeenCalledTimes(2)
})

describe('delete confirmation titles', () => {
  const listed = { id: 'demo-1', title: 'Listed' }

  it('keeps the title without restoring a selection cleared by fetchIssue', async () => {
    const { dialogs, selectedIssue } = await setup()
    await dialogs.handleDeleteIssue()
    expect(dialogs.isDeleteDialogOpen.value).toBe(true)
    expect(dialogs.deleteTargetTitles.value).toEqual(['Selected'])
    expect(selectedIssue.value).toBeNull()
  })

  it('prefers fresh data over the list', async () => {
    const { dialogs } = await setup([listed], { id: 'demo-1', title: 'Fresh' })
    await dialogs.handleDeleteIssue()
    expect(dialogs.deleteTargetTitles.value).toEqual(['Fresh'])
  })

  it('prefers the list over the original selection', async () => {
    const { dialogs } = await setup([listed])
    await dialogs.handleDeleteIssue()
    expect(dialogs.deleteTargetTitles.value).toEqual(['Listed'])
  })

  it('uses the saved title only for the matching ID, even after an earlier lookup', async () => {
    const { dialogs } = await setup()
    dialogs.multiSelectMode.value = true
    dialogs.selectedIds.value = ['demo-2', 'demo-1']
    await dialogs.handleDeleteIssue()
    expect(dialogs.deleteTargetTitles.value).toEqual(['demo-2', 'Selected'])
  })
})

it('only notifies success and refreshes Ready after a confirmed close', async () => {
  const { dialogs, closeIssue, success, error, fetchStats } = await setup()
  closeIssue.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  await dialogs.confirmClose()
  expect(error).toHaveBeenCalledOnce()
  expect(success).not.toHaveBeenCalled()
  expect(fetchStats).not.toHaveBeenCalled()
  await dialogs.confirmClose()
  expect(success).toHaveBeenCalledOnce()
  expect(fetchStats).toHaveBeenCalledOnce()
  expect(error).toHaveBeenCalledOnce()
})

it('shows a refresh warning without losing the close success or Ready update', async () => {
  const { dialogs, closeIssue, issueError, success, warning, error, fetchStats } = await setup()
  closeIssue.mockResolvedValueOnce(true)
  issueError.value = 'refresh refused'
  await dialogs.confirmClose()
  expect(success).toHaveBeenCalledOnce()
  expect(warning).toHaveBeenCalledWith(['notifications.issue.refreshFailed', undefined], 'refresh refused', { issueId: 'demo-1' })
  expect(error).not.toHaveBeenCalled()
  expect(fetchStats).toHaveBeenCalledOnce()
})

it('reports conflicting attachment folders once for a multi-file copy', async () => {
  const { dialogs, error } = await setup()
  vi.mocked(invoke).mockRejectedValueOnce('Conflicting attachment folders: demo-1 and 1')
  await dialogs.handleAttachImage(['a.md', 'b.md'])
  expect(invoke).toHaveBeenCalledOnce()
  expect(error).toHaveBeenCalledWith(['notifications.issue.attachmentConflict', { full: 'demo-1', short: '1' }])
})

it('keeps gate records out of ordinary link target pickers', async () => {
  const { dialogs } = await setup([{ id: 'g', title: 'Gate', type: 'gate' }, { id: 't', title: 'Task' }])
  dialogs.openAddRelationDialog('demo-1')
  dialogs.openAddBlockerDialog('demo-1')
  expect(dialogs.addRelFilteredOptions.value.map(row => row.id)).toEqual(['t'])
  expect(dialogs.addBlockerFilteredOptions.value.map(row => row.id)).toEqual(['t'])
})
