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
  vi.stubGlobal('useNotification', () => ({}))
  vi.stubGlobal('useDashboard', () => ({}))
  vi.stubGlobal('useIssues', () => ({
    selectedIssue,
    filteredIssues: ref(list),
    async fetchIssue() {
      selectedIssue.value = fresh
      return fresh
    },
  }))
  const { useIssueDialogs } = await import('~/composables/useIssueDialogs')
  return { dialogs: useIssueDialogs(), selectedIssue }
}

afterEach(() => vi.unstubAllGlobals())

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
