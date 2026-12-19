import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: vi.fn() }) }))
vi.mock('~/utils/bd-api', () => ({}))

type IssueLabel = { id: string; title: string }

async function setup(list: IssueLabel[] = [], fresh: IssueLabel | null = null) {
  vi.resetModules()
  const selectedIssue = ref<IssueLabel | null>({ id: 'demo-1', title: 'Selected' })
  vi.stubGlobal('ref', ref)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useBeadsPath', () => ({}))
  const fetchStats = vi.fn()
  const addDependency = vi.fn().mockResolvedValue(true)
  const removeDependency = vi.fn().mockResolvedValue(true)
  const success = vi.fn()
  vi.stubGlobal('useNotification', () => ({ success, error: vi.fn() }))
  vi.stubGlobal('useIssues', () => ({
    dashboard: { fetchStats },
    addDependency,
    removeDependency,
    selectedIssue,
    filteredIssues: ref(list),
    async fetchIssue() {
      selectedIssue.value = fresh
      return fresh
    },
  }))
  const { useIssueDialogs } = await import('~/composables/useIssueDialogs')
  return { dialogs: useIssueDialogs(), selectedIssue, fetchStats, addDependency, removeDependency, success }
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
