import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import type { Issue } from '~/types/issue'
import { makeDeferred } from '../helpers/deferred'
import { useFilters } from '~/composables/useFilters'
import { useExclusionFilters } from '~/composables/useExclusionFilters'
import { usePollScheduler } from '~/composables/usePollScheduler'
import { useIssueDates, watchDeferredWake } from '~/composables/useIssueDates'
import { bdIssueDate, bdAddRelation, bdRemoveRelation, bdAddDependency, bdAddComment, bdCheckChanged, bdCreate, bdDelete, bdPollData, bdList, bdRemoveDependency, bdShow, bdClose, bdUpdate, logFrontend } from '~/utils/bd-api'
import type { PollData } from '~/utils/bd-api'

// Мокируем все composable-зависимости useIssues до импорта
const notifySuccessMock = vi.fn()
vi.mock('~/composables/useNotification', () => ({
  useNotification: () => ({
    success: notifySuccessMock,
    error: vi.fn(),
    warning: vi.fn(),
    notify: vi.fn(),
    dismiss: vi.fn(),
    notifications: { value: [] },
  }),
}))

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, args?: Record<string, string>) =>
    args?.required ? `${key} ${args.current} → ${args.required}` : key }),
}))

vi.mock('~/utils/bd-api', () => ({
  bdIssueDate: vi.fn(),
  bdList: vi.fn().mockResolvedValue([]),
  bdCount: vi.fn().mockResolvedValue({ count: 0, lastUpdated: null }),
  bdShow: vi.fn().mockResolvedValue(null),
  bdCreate: vi.fn().mockResolvedValue(null),
  bdUpdate: vi.fn().mockResolvedValue(null),
  bdClose: vi.fn().mockResolvedValue(false),
  bdDelete: vi.fn().mockResolvedValue(undefined),
  bdAddComment: vi.fn().mockResolvedValue({ success: true }),
  bdAddDependency: vi.fn().mockResolvedValue(undefined),
  bdRemoveDependency: vi.fn().mockResolvedValue({ success: true }),
  bdAddRelation: vi.fn().mockResolvedValue(undefined),
  bdRemoveRelation: vi.fn().mockResolvedValue(undefined),
  bdCheckChanged: vi.fn(),
  bdPollData: vi.fn().mockResolvedValue({ openIssues: [], closedIssues: [], readyIssues: [] }),
  bdPollDataCached: vi.fn().mockResolvedValue(null),
  logFrontend: vi.fn().mockReturnValue(Promise.resolve()),
}))

vi.mock('~/composables/useProjectStorage', () => ({
  useProjectStorage: (_key: string, defaultValue: unknown) => ({ value: defaultValue }),
}))

vi.mock('~/composables/useFilters', () => ({
  useFilters: () => ({
    filters: { value: { status: [], priority: [], type: [], labels: [], assignee: [], search: '' } },
    workflowStatuses: { value: ['open', 'in_progress'] },
    allStatuses: { value: [] },
    toggleStatus: vi.fn(),
    toggleType: vi.fn(),
    togglePriority: vi.fn(),
    toggleAssignee: vi.fn(),
    clearFilters: vi.fn(),
    setStatusFilter: vi.fn(),
    setAllFilters: vi.fn(),
    setSearch: vi.fn(),
    toggleLabelFilter: vi.fn(),
    exclusions: { value: {} },
  }),
}))

// Reactive beadsPath — allows mutating mid-promise to simulate project switch
const beadsPathRef = ref('/test/project')
vi.mock('~/composables/useBeadsPath', () => ({
  useBeadsPath: () => ({ beadsPath: beadsPathRef, hasStoredPath: ref(true) }),
}))

vi.mock('~/composables/useRepairDatabase', () => ({
  useRepairDatabase: () => ({
    checkError: vi.fn().mockReturnValue(false),
    needsRepair: { value: false },
  }),
}))

vi.mock('~/composables/useMigrateToDolt', () => ({
  useMigrateToDolt: () => ({
    checkError: vi.fn().mockReturnValue(false),
    needsMigration: { value: false },
  }),
}))

vi.mock('~/composables/useStatuses', () => ({
  useStatuses: () => ({
    getMeta: vi.fn().mockReturnValue(null),
    statuses: ref([{ name: 'open', category: 'active' }, { name: 'closed', category: 'done' }]),
    workflowStatuses: { value: [] },
    allStatuses: { value: [] },
  }),
}))

vi.mock('~/composables/usePinnedIssues', () => ({
  usePinnedIssues: () => ({ pinnedIssueIds: { value: new Set() } }),
}))

const excludedLabels: string[] = []
vi.mock('~/composables/useExclusionFilters', () => ({
  useExclusionFilters: () => ({ exclusions: { value: { status: [], priority: [], type: [], labels: excludedLabels, assignee: [] } } }),
}))

// Импортируем после мокирования
const { notifyStatusTransitions, setLocalWriteNotifier, useIssues, resetForTests } = await import('~/composables/useIssues')

// Вспомогательная функция для создания Issue-заглушки
function makeIssue(id: string, status = 'open'): Issue {
  return {
    id,
    title: `Issue ${id}`,
    description: '',
    status,
    priority: 'p2',
    type: 'task',
    labels: [],
    comments: [],
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  }
}

// Заглушка для функции перевода
const t = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key

describe('notifyStatusTransitions — skipNotifications guard', () => {
  beforeEach(() => {
    notifySuccessMock.mockClear()
  })

  it('skipNotifications=true — не вызывает notify при удалении задач', () => {
    const oldIssues = [makeIssue('a-1'), makeIssue('a-2'), makeIssue('a-3')]
    const newIssues: Issue[] = [] // все «удалены»

    notifyStatusTransitions(oldIssues, newIssues, t, { skipNotifications: true })

    expect(notifySuccessMock).not.toHaveBeenCalled()
  })

  it('skipNotifications=true — не вызывает notify при смене статуса', () => {
    const oldIssues = [makeIssue('a-1', 'open')]
    const newIssues = [makeIssue('a-1', 'closed')]

    notifyStatusTransitions(oldIssues, newIssues, t, { skipNotifications: true })

    expect(notifySuccessMock).not.toHaveBeenCalled()
  })

  it('skipNotifications=false — вызывает notify при удалении задач', () => {
    const oldIssues = [makeIssue('a-1'), makeIssue('a-2')]
    const newIssues: Issue[] = [] // оба «удалены»

    notifyStatusTransitions(oldIssues, newIssues, t, { skipNotifications: false })

    expect(notifySuccessMock).toHaveBeenCalledTimes(2)
  })

  it('skipNotifications=false — вызывает notify при закрытии задачи', () => {
    const oldIssues = [makeIssue('a-1', 'open')]
    const newIssues = [makeIssue('a-1', 'closed')]

    notifyStatusTransitions(oldIssues, newIssues, t, { skipNotifications: false })

    expect(notifySuccessMock).toHaveBeenCalledTimes(1)
    expect(notifySuccessMock).toHaveBeenCalledWith(
      expect.stringContaining('notifications.issue.closed'),
      'Issue a-1',
      expect.objectContaining({ issueId: 'a-1' }),
    )
  })

  it('без изменений — notify не вызывается', () => {
    const issues = [makeIssue('a-1', 'open'), makeIssue('a-2', 'in_progress')]

    notifyStatusTransitions(issues, [...issues], t, { skipNotifications: false })

    expect(notifySuccessMock).not.toHaveBeenCalled()
  })

  it('skipNotifications по умолчанию (undefined) — notify вызывается (легитимный сценарий)', () => {
    const oldIssues = [makeIssue('b-1')]
    const newIssues: Issue[] = []

    // Вызов без 4-го аргумента — должен работать как false (notify включены)
    notifyStatusTransitions(oldIssues, newIssues, t)

    expect(notifySuccessMock).toHaveBeenCalledTimes(1)
  })
})

// Nuxt auto-imports required by useIssues() — not available in vitest without polyfill
// Define them as globalThis stubs so useIssues() can call them
// useBeadsPath returns reactive beadsPathRef so race tests can mutate path mid-flight
;(globalThis as Record<string, unknown>).useBeadsPath = () => ({ beadsPath: beadsPathRef, hasStoredPath: ref(true) })
;(globalThis as Record<string, unknown>).useFilters ??= useFilters
;(globalThis as Record<string, unknown>).useRepairDatabase ??= () => ({ checkError: vi.fn().mockReturnValue(false), needsRepair: { value: false } })
;(globalThis as Record<string, unknown>).useMigrateToDolt ??= () => ({ checkError: vi.fn().mockReturnValue(false), needsMigration: { value: false } })
;(globalThis as Record<string, unknown>).useExclusionFilters ??= useExclusionFilters
;(globalThis as Record<string, unknown>).usePinnedIssues ??= () => ({ pinnedIssueIds: { value: new Set() } })
;(globalThis as Record<string, unknown>).useStatuses ??= () => ({ getMeta: vi.fn().mockReturnValue(null), workflowStatuses: { value: [] }, allStatuses: { value: [] } })

describe('setLocalWriteNotifier — localWriteNotifier integration', () => {
  beforeEach(() => {
    vi.mocked(bdCreate).mockReset()
    setLocalWriteNotifier(null)
  })

  it('createIssue calls registered localWriteNotifier on success', async () => {
    vi.mocked(bdCreate).mockResolvedValue({ id: 'test-1', title: 'Test', status: 'open' } as never)

    const notifier = vi.fn()
    setLocalWriteNotifier(notifier)

    const { createIssue } = useIssues()
    await createIssue({ title: 'Test', type: 'task', priority: 'p2' } as Parameters<typeof createIssue>[0])

    expect(notifier).toHaveBeenCalledTimes(1)
  })

  it('createIssue does NOT call notifier on failure', async () => {
    vi.mocked(bdCreate).mockRejectedValue(new Error('bd create failed'))

    const notifier = vi.fn()
    setLocalWriteNotifier(notifier)

    const { createIssue } = useIssues()
    await createIssue({ title: 'Test', type: 'task', priority: 'p2' } as Parameters<typeof createIssue>[0])

    expect(notifier).not.toHaveBeenCalled()
  })
})

// ─── Race condition guards ─────────────────────────────────────────────────

describe('fetchPollData — stale-path guard', () => {
  beforeEach(() => {
    beadsPathRef.value = '/proj/A'
    resetForTests()
    vi.mocked(bdPollData).mockReset()
    vi.mocked(logFrontend).mockClear()
  })

  it('refreshes claim fields independently of updatedAt through cache, poll and list', async () => {
    const state = useIssues()
    const row = { ...makeIssue('a'), assignee: 'alice' }
    state.applyWarmUpSnapshot({ issues: [row], readyIssues: [] })
    expect(state.listIncomplete.value).toBe(true)
    state.selectIssue({ ...row, workingNotes: 'detail' })
    const claim = { ...row, heartbeatAt: '2026-02-01T10:00:00Z', leaseExpiresAt: '2026-02-01T10:05:00Z' }
    vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: [claim], closedIssues: [], readyIssues: [] })
    await state.fetchPollData()
    expect(state.issues.value[0]).toMatchObject(claim)
    expect(state.selectedIssue.value).toMatchObject({ ...claim, workingNotes: 'detail' })
    expect(state.listIncomplete.value).toBe(false)
    vi.mocked(bdList).mockResolvedValueOnce([{ ...claim, leaseExpiresAt: null, listIncomplete: true }])
    await state.fetchIssues()
    expect(state.issues.value[0]?.leaseExpiresAt).toBe(claim.leaseExpiresAt)
    expect(state.selectedIssue.value?.leaseExpiresAt).toBe(claim.leaseExpiresAt)
    expect(state.listIncomplete.value).toBe(true)
    vi.mocked(bdList).mockResolvedValueOnce([{ ...row, leaseExpiresAt: null, heartbeatAt: null }])
    await state.fetchIssues()
    expect(state.issues.value[0]?.leaseExpiresAt).toBeNull()
    expect(state.selectedIssue.value?.leaseExpiresAt).toBeNull()
    expect(state.listIncomplete.value).toBe(false)
  })

  it('keeps searchable comments on heartbeat-only polls but not after revision or count changes', async () => {
    const state = useIssues()
    const row = { ...makeIssue('a'), assignee: 'alice', commentCount: 1 }
    const comments = [{ id: 'c', author: 'Lab', content: 'searchable', createdAt: row.createdAt }]
    for (const change of [{}, { updatedAt: '2026-02-01T10:00:00Z' }, { commentCount: 0 }]) {
      state.issues.value = [{ ...row, comments }]
      vi.mocked(bdPollData).mockResolvedValueOnce({
        openIssues: [{ ...row, ...change, heartbeatAt: '2026-02-01T10:05:00Z', commentsIncomplete: true }],
        closedIssues: [], readyIssues: [],
      })
      await state.fetchPollData()
      expect(state.issues.value[0]?.comments).toEqual(Object.keys(change).length ? [] : comments)
    }
  })

  it('preserves partial claim data only for the same assignee', async () => {
    const state = useIssues()
    const row = { ...makeIssue('a'), assignee: 'alice', listIncomplete: true }
    const claim = { heartbeatAt: '2026-02-01T10:00:00Z', leaseExpiresAt: '2026-02-01T10:05:00Z' }
    state.issues.value = [{ ...row, ...claim }]
    state.selectIssue({ ...row, ...claim })
    for (const assignee of ['alice', 'bob']) {
      vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: [{ ...row, assignee }], closedIssues: [], readyIssues: [] })
      await state.fetchPollData()
      for (const issue of [state.issues.value[0], state.selectedIssue.value]) {
        expect(issue?.heartbeatAt).toBe(assignee === 'alice' ? claim.heartbeatAt : undefined)
        expect(issue?.leaseExpiresAt).toBe(assignee === 'alice' ? claim.leaseExpiresAt : undefined)
      }
    }
  })

  it.each(['poll', 'list'])('skips transitions on a partial %s and its recovery only', async source => {
    const state = useIssues()
    const rows = [makeIssue('a'), makeIssue('b'), makeIssue('c')]
    const load = async (issues: Issue[]) => {
      if (source === 'poll') {
        vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: issues, closedIssues: [], readyIssues: [] })
        await state.fetchPollData()
      } else {
        vi.mocked(bdList).mockResolvedValueOnce(issues)
        await state.fetchIssues()
      }
    }
    await load(rows)
    notifySuccessMock.mockClear()
    await load(rows.slice(1).map(row => ({ ...row, listIncomplete: true })))
    await load(rows)
    expect(notifySuccessMock).not.toHaveBeenCalled()
    expect(state.newlyAddedIds.value.size).toBe(0)
    await load(rows.slice(1))
    expect(notifySuccessMock).toHaveBeenCalledTimes(1)
  })

  it('ignores a late poll after a newer manual read and preserves a claim on sparse show', async () => {
    const state = useIssues()
    const stale = makeDeferred<PollData>()
    vi.mocked(bdPollData).mockReturnValueOnce(stale.promise)
    const poll = state.fetchPollData()
    const row = { ...makeIssue('a'), assignee: 'alice', leaseExpiresAt: '2026-02-01T10:00:00Z' }
    vi.mocked(bdList).mockResolvedValueOnce([row])
    await state.fetchIssues()
    stale.resolve({ openIssues: [makeIssue('a')], closedIssues: [], readyIssues: [] })
    expect(await poll).toBeNull()
    vi.mocked(bdShow).mockResolvedValueOnce({ ...makeIssue('a'), assignee: 'alice' })
    await state.fetchIssue('a')
    expect(state.selectedIssue.value?.leaseExpiresAt).toBe(row.leaseExpiresAt)
    expect(state.issues.value[0]?.leaseExpiresAt).toBe(row.leaseExpiresAt)
  })

  it('does not let a late show replace a fresher claim or another ID', async () => {
    const state = useIssues()
    const row = { ...makeIssue('a'), assignee: 'alice' }
    state.selectIssue(row)
    const show = makeDeferred<Issue>()
    vi.mocked(bdShow).mockReturnValueOnce(show.promise)
    const delayed = state.fetchIssue('a')
    vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: [{ ...row, assignee: 'bob' }], closedIssues: [], readyIssues: [] })
    await state.fetchPollData()
    show.resolve({ ...makeIssue('a'), assignee: 'alice' })
    await delayed
    expect(state.selectedIssue.value?.assignee).toBe('bob')
    vi.mocked(bdShow).mockResolvedValueOnce(makeIssue('b'))
    await state.fetchIssue('a')
    expect(state.selectedIssue.value?.id).toBe('a')
  })

  it('limits collapsed previews to the selected assignee without changing epic progress', () => {
    const filters = ref(useFilters().filters.value)
    vi.stubGlobal('useFilters', () => ({ ...useFilters(), filters }))
    try {
      const { issues, groupedIssues, pageSize } = useIssues()
      const epic = { ...makeIssue('p-1'), type: 'epic', assignee: 'Alice' }
      const bob = { ...makeIssue('p-1.1', 'in_progress'), assignee: 'Bob', dueAt: '2026-12-26T12:00:00Z' }
      const alice = { ...makeIssue('p-1.2', 'in_progress'), assignee: 'Alice' }
      issues.value = [epic, bob, makeIssue('p-1.3', 'closed')]
      filters.value.assignee = ['Alice']
      expect(groupedIssues.value).toMatchObject([{ epic, children: [], childCount: 2, closedChildCount: 1 }])
      expect(groupedIssues.value[0]?.inProgressChild).toBeUndefined()

      issues.value.push(alice)
      const progress = { childCount: 3, closedChildCount: 1 }
      expect(groupedIssues.value).toMatchObject([{
        ...progress, children: [alice], inProgressChild: { id: alice.id, title: alice.title },
      }])
      const originalSize = pageSize.value
      try {
        pageSize.value = 1
        expect(groupedIssues.value).toMatchObject([{ epic, children: [], inProgressChild: { id: alice.id } }])
      } finally {
        pageSize.value = originalSize
      }
      filters.value.assignee = []
      expect(groupedIssues.value).toMatchObject([{
        ...progress, inProgressChild: { id: bob.id, dueAt: bob.dueAt },
      }])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('counts all epic children in Ready without restoring an unready parent', () => {
    const { issues, readyOnly, dashboard, groupedIssues } = useIssues()
    const epic = { ...makeIssue('epic'), type: 'epic' }
    const child = makeIssue('epic.1')
    issues.value = [epic, child, makeIssue('epic.2', 'closed')]
    readyOnly.value = true
    dashboard.updateFromPollData({ readyIssues: [epic, child] })
    expect(groupedIssues.value).toMatchObject([{ epic, children: [child], childCount: 2, closedChildCount: 1 }])
    dashboard.updateFromPollData({ readyIssues: [child] })
    expect(groupedIssues.value).toMatchObject([{ epic: null, children: [child] }])
    dashboard.clearStats()
  })

  it('keeps the issue list and forwards the readiness failure instead of returning an empty array', async () => {
    const row = makeIssue('ordinary')
    vi.mocked(bdPollData).mockResolvedValueOnce({
      openIssues: [row], closedIssues: [], readyIssues: null, readyError: 'ready refused',
    })
    const { fetchPollData, issues, dashboard } = useIssues()
    const data = await fetchPollData()
    expect(issues.value.map(i => i.id)).toEqual([row.id])
    expect(data).toMatchObject({ readyIssues: null, readyError: 'ready refused' })
    dashboard.updateFromPollData(data!)
    expect(dashboard.error.value).toBe('ready refused')
    dashboard.clearStats()
  })

  // 8.3 — success-path bail: path changes after IPC resolves
  it('returns null and does not mutate issues when path changes mid-flight', async () => {
    const { promise: ipcPromise, resolve: resolvePoll } = makeDeferred<PollData>()
    vi.mocked(bdPollData).mockReturnValue(ipcPromise)

    const { fetchPollData, issues } = useIssues()
    const promise = fetchPollData()

    // Simulate project switch while IPC is in-flight
    beadsPathRef.value = '/proj/B'

    resolvePoll({ openIssues: [makeIssue('a-1')], closedIssues: [], readyIssues: [] })
    const result = await promise

    expect(result).toBeNull()
    expect(issues.value).toEqual([])
  })

  // 8.4 — error-path bail: IPC rejects AFTER switch — error.value must stay null
  it('suppresses error and returns null when IPC rejects after path switch', async () => {
    let rejectPoll!: (e: Error) => void
    vi.mocked(bdPollData).mockReturnValue(
      new Promise((_, r) => { rejectPoll = r }),
    )

    const { fetchPollData, error } = useIssues()
    const promise = fetchPollData()

    beadsPathRef.value = '/proj/B'
    rejectPoll(new Error('network error'))
    const result = await promise

    expect(result).toBeNull()
    expect(error.value).toBeNull()
    expect(vi.mocked(logFrontend)).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('[fetchPollData] suppressed stale-path error'),
    )
  })

  // 8.5 — inverse: error correctly propagated when path did NOT change
  it('sets error.value when IPC rejects and path is unchanged', async () => {
    vi.mocked(bdPollData).mockRejectedValue(new Error('bd error'))

    const { fetchPollData, error } = useIssues()
    const result = await fetchPollData()

    expect(result).toBeNull()
    expect(error.value).toBe('bd error')
  })

  it('warns when a redirect breaks with rows on screen and retries even if the revision is unchanged', async () => {
    const { fetchPollData, checkPollChanged, issues, pollPathWarning } = useIssues()
    const data = { openIssues: [makeIssue('A-1')], closedIssues: [], readyIssues: [] }
    vi.mocked(bdPollData).mockResolvedValue(data)
    await fetchPollData()
    vi.mocked(bdCheckChanged).mockRejectedValueOnce('Invalid .beads/redirect')
    expect(await checkPollChanged()).toBe(false)
    expect(issues.value).toHaveLength(1)
    expect(pollPathWarning.value).toBe('page.pollPathUnavailable')
    vi.mocked(bdCheckChanged).mockResolvedValueOnce(false)
    expect(await checkPollChanged()).toBe(true)
    await fetchPollData()
    expect(pollPathWarning.value).toBeNull()

    vi.mocked(bdPollData).mockRejectedValueOnce('POLL_PATH_UNAVAILABLE')
    await fetchPollData()
    expect(pollPathWarning.value).toBe('page.pollPathUnavailable')
    beadsPathRef.value = '/other'
    expect(pollPathWarning.value).toBeNull()
  })

  it('shows both schema versions instead of suggesting repair or storage migration', async () => {
    vi.mocked(bdPollData).mockRejectedValueOnce('MIGRATE_CONSENT:66:74')
    const { fetchPollData, schemaWarning, error } = useIssues()
    expect(await fetchPollData()).toBeNull()
    expect(schemaWarning.value).toBe('page.dialogs.migration.schemaConsent 66 → 74')
    expect(error.value).toBe(schemaWarning.value)
  })

  // 8.6 — selectedIssue sanctity: stale fetch must not overwrite selectedIssue from new project
  it('does not overwrite selectedIssue that was set for the new project', async () => {
    const newProjectIssue = makeIssue('B-1')
    const { promise: ipcPromise, resolve: resolvePoll } = makeDeferred<PollData>()
    vi.mocked(bdPollData).mockReturnValue(ipcPromise)

    const { fetchPollData, selectedIssue } = useIssues()
    // Simulate that new project already set selectedIssue
    selectedIssue.value = newProjectIssue

    const promise = fetchPollData()
    beadsPathRef.value = '/proj/B'

    resolvePoll({ openIssues: [makeIssue('A-1')], closedIssues: [], readyIssues: [] })
    await promise

    expect(selectedIssue.value).toEqual(newProjectIssue)
  })

  // 8.7 — lastKnownCount/Updated sanctity
  it('does not overwrite lastKnownCount after path switch', async () => {
    const { fetchPollData } = useIssues()

    // Pre-populate lastKnownCount by running a successful fetch first
    vi.mocked(bdPollData).mockResolvedValueOnce({
      openIssues: [makeIssue('B-1'), makeIssue('B-2')],
      closedIssues: [],
      readyIssues: [],
    })
    await fetchPollData()
    // lastKnownCount should now be 2

    // Now set up stale flight
    const { promise: ipcPromise, resolve: resolvePoll } = makeDeferred<PollData>()
    vi.mocked(bdPollData).mockReturnValue(ipcPromise)
    const staleFlight = fetchPollData()
    beadsPathRef.value = '/proj/C'
    resolvePoll({ openIssues: [makeIssue('A-1')], closedIssues: [], readyIssues: [] })
    await staleFlight

    // lastKnownCount must not be 1 (stale A's data)
    // It should stay at 2 (from B's fetch before the switch)
    const { issues } = useIssues()
    // issues.value is still 2 items from the B-fetch (not overwritten by stale A-fetch)
    expect(issues.value.length).toBe(2)
  })
})

describe('fetchIssues — stale-path guard', () => {
  beforeEach(() => {
    beadsPathRef.value = '/proj/A'
    resetForTests()
    vi.mocked(bdList).mockReset()
  })

  it('accepts searchable comment bodies for an unchanged poll revision', async () => {
    const { fetchIssues, issues } = useIssues()
    const issue = makeIssue('a-1')
    const comments = [{ id: 'c', author: 'Lab', content: 'needle', createdAt: issue.createdAt }]
    vi.mocked(bdList).mockResolvedValueOnce([issue]).mockResolvedValueOnce([{ ...issue, comments }])
    await fetchIssues()
    await fetchIssues()
    expect(issues.value[0]?.comments).toEqual(comments)
  })

  it('returns without mutating issues when path changes mid-flight', async () => {
    const { promise: ipcPromise, resolve: resolveList } = makeDeferred<Issue[]>()
    vi.mocked(bdList).mockReturnValue(ipcPromise)

    const { fetchIssues, issues } = useIssues()
    const promise = fetchIssues()
    beadsPathRef.value = '/proj/B'

    resolveList([makeIssue('a-1')])
    await promise

    expect(issues.value).toEqual([])
  })

  // 8.8 — isLoading race: stale fetchIssues bail must not reset isLoading of the new fetch
  it('does not reset isLoading after stale bail in finally block', async () => {
    const { promise: promiseDeferredA, resolve: resolveA } = makeDeferred<Issue[]>()
    const { promise: promiseDeferredB, resolve: resolveB } = makeDeferred<Issue[]>()

    // First call (A): stays in-flight
    vi.mocked(bdList)
      .mockReturnValueOnce(promiseDeferredA)
      .mockReturnValueOnce(promiseDeferredB)

    const { fetchIssues, isLoading } = useIssues()

    // Start fetch A (path = /proj/A)
    const promiseA = fetchIssues()
    expect(isLoading.value).toBe(true)

    // Switch path — new fetch starts
    beadsPathRef.value = '/proj/B'
    const promiseB = fetchIssues()
    expect(isLoading.value).toBe(true)

    // A resolves — should bail without touching isLoading
    resolveA([makeIssue('a-1')])
    await promiseA

    // isLoading must still be true (B is still in-flight)
    expect(isLoading.value).toBe(true)

    // B resolves normally
    resolveB([makeIssue('b-1')])
    await promiseB

    expect(isLoading.value).toBe(false)
  })
})

it('deletes only the chosen issue without a follow-up purge or a complete list', async () => {
  resetForTests()
  const { deleteIssue, issues } = useIssues()
  issues.value = [makeIssue('a-1'), makeIssue('a-2')]
  vi.mocked(bdDelete).mockRejectedValueOnce(new Error('refused'))
  expect(await deleteIssue('a-1')).toBe(false)
  expect(issues.value.map(i => i.id)).toEqual(['a-1', 'a-2'])

  expect(await deleteIssue('a-1')).toBe(true)
  expect(issues.value.map(i => i.id)).toEqual(['a-2'])
})

describe('updateIssue', () => {
  it.each([
    ['open', '', 'in_progress', 'Alice'],
    ['in_progress', 'Alice', 'in_progress', 'Bob'],
    ['open', '', 'blocked', ''],
  ] as const)('rejects stale deferral %s/%s → %s/%s before any write', async (status, assignee, next, owner) => {
    resetForTests()
    const { selectIssue, selectedIssue, updateIssue, error } = useIssues()
    selectIssue({ ...makeIssue('a-1', status), assignee })
    const current = { ...makeIssue('a-1', next), assignee: owner }
    vi.mocked(bdShow).mockResolvedValueOnce(current).mockResolvedValueOnce(current)
    vi.mocked(bdUpdate).mockClear()
    const draft = { title: 'Edited', status: 'deferred', expectedClaim: { status, assignee } }
    expect(await updateIssue('a-1', draft)).toBeNull()
    expect(bdUpdate).not.toHaveBeenCalled()
    expect(error.value).toBe('dates.claimChanged')
    expect(selectedIssue.value).toMatchObject({ status: next, assignee: owner })
    const retry = { ...draft, expectedClaim: { status: next, assignee: owner } }
    vi.mocked(bdUpdate).mockResolvedValueOnce({ ...current, ...retry })
    expect(await updateIssue('a-1', retry)).toMatchObject({ title: 'Edited', status: 'deferred' })
    expect(bdUpdate).toHaveBeenCalledExactlyOnceWith('a-1', retry, beadsPathRef.value)
  })

  it('refreshes a guard mismatch between show and update without replaying the edit', async () => {
    resetForTests()
    const { selectIssue, selectedIssue, updateIssue, error } = useIssues()
    const issue = makeIssue('a-1')
    selectIssue(issue)
    vi.mocked(bdShow).mockResolvedValueOnce(issue).mockResolvedValueOnce({ ...issue, assignee: 'Bob' })
    vi.mocked(bdUpdate).mockClear().mockRejectedValueOnce('DEFER_TARGET_CHANGED')
    expect(await updateIssue('a-1', { status: 'deferred', expectedClaim: { status: 'open', assignee: '' } })).toBeNull()
    expect(bdUpdate).toHaveBeenCalledTimes(1)
    expect(error.value).toBe('dates.claimChanged')
    expect(selectedIssue.value?.assignee).toBe('Bob')
  })

  it('does not apply an earlier form submission after the same issue is reopened', async () => {
    resetForTests()
    const { selectIssue, updateIssue } = useIssues()
    const issue = makeIssue('a-1')
    selectIssue(issue)
    const show = makeDeferred<Issue>()
    vi.mocked(bdShow).mockReturnValueOnce(show.promise)
    vi.mocked(bdUpdate).mockClear()
    const pending = updateIssue('a-1', { status: 'deferred', expectedClaim: { status: 'open', assignee: '' } })
    selectIssue(null)
    selectIssue(issue)
    show.resolve(issue)
    expect(await pending).toBeNull()
    expect(bdUpdate).not.toHaveBeenCalled()
  })

  it('refuses unverifiable deferral without clearing the selection', async () => {
    resetForTests()
    const { selectIssue, selectedIssue, updateIssue, error } = useIssues()
    const original = makeIssue('a-1')
    selectIssue(original)
    vi.mocked(bdShow).mockRejectedValueOnce('denied').mockResolvedValueOnce(null).mockResolvedValueOnce(makeIssue('b-1'))
    vi.mocked(bdUpdate).mockClear()
    for (let i = 0; i < 3; i++) {
      expect(await updateIssue('a-1', { status: 'deferred', expectedClaim: { status: 'open', assignee: '' } })).toBeNull()
      expect(error.value).toBe('dates.claimUnverified')
      expect(selectedIssue.value).toEqual(original)
    }
    expect(bdUpdate).not.toHaveBeenCalled()
  })

  it('keeps the selection on rejection or null and exposes only the confirmed retry on reopen', async () => {
    resetForTests()
    const { selectIssue, selectedIssue, issues, error, updateIssue, fetchIssue } = useIssues()
    const original = makeIssue('a-1')
    issues.value = [original]
    selectIssue(original)
    const draft = { title: 'Edited' }
    vi.mocked(bdUpdate)
      .mockRejectedValueOnce('notes rejected')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...original, ...draft })

    expect(await updateIssue(original.id, draft)).toBeNull()
    expect(error.value).toBe('notes rejected')
    expect(await updateIssue(original.id, draft)).toBeNull()
    expect(error.value).toBeNull()
    expect(selectedIssue.value).toEqual(original)
    expect(issues.value).toEqual([original])

    expect(await updateIssue(original.id, draft)).toMatchObject(draft)
    selectIssue(null)
    expect(issues.value[0]).toMatchObject(draft)
    vi.mocked(bdShow).mockResolvedValueOnce({ ...original, ...draft })
    await fetchIssue(original.id)
    expect(selectedIssue.value?.title).toBe(draft.title)
  })
})

describe('fetchIssue — comments and reverse links', () => {
  beforeEach(() => {
    beadsPathRef.value = '/proj/A'
    resetForTests()
    vi.mocked(bdShow).mockReset()
  })

  it('shows the saved body and links once after add, list refresh, poll and reopen', async () => {
    const { issues, selectIssue, selectedIssue, addComment, fetchIssues, fetchPollData, fetchIssue } = useIssues()
    const parent = makeIssue('a-1')
    const row = makeIssue('a-1.1')
    const child = makeIssue('a-1.1.1')
    const comments = [{ id: 'c', author: 'Lab', content: 'Probe', createdAt: row.createdAt }]
    const full = { ...row, comments, commentCount: 1, children: [child], blockedBy: ['up'], blocks: ['down'],
      parent: { ...parent, title: '' } }
    const rows = [parent, { ...row, commentCount: 1, commentsIncomplete: true, dependentsIncomplete: true }, child]
    issues.value = [parent, row, child]
    selectIssue(row)
    vi.mocked(bdShow).mockImplementation(async () => ({ ...full }))
    expect(await addComment(row.id, 'Probe')).toBe(true)
    const check = () => {
      expect(selectedIssue.value).toMatchObject({ comments, commentCount: 1, blockedBy: ['up'], blocks: ['down'],
        parent: { id: parent.id, title: parent.title }, children: [{ id: child.id }] })
    }
    check()
    vi.mocked(bdList).mockResolvedValueOnce(rows)
    await fetchIssues()
    check()
    vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: rows, closedIssues: [], readyIssues: [] })
    await fetchPollData()
    check()
    expect(bdShow).toHaveBeenCalledTimes(1)
    selectIssue(null)
    await fetchIssue(row.id)
    check()
  })

  it('updates the displayed links without replacing the open card when only related rows change', async () => {
    const { issues, fetchIssue, selectedIssue, fetchPollData } = useIssues()
    const parent = makeIssue('parent')
    const row = makeIssue('middle')
    const child = makeIssue('child')
    const comments = [{ id: 'c', author: 'Lab', content: 'Keep', createdAt: row.createdAt }]
    issues.value = [parent, row, child]
    vi.mocked(bdShow).mockResolvedValueOnce({ ...row, comments, parent, children: [child] })
    await fetchIssue(row.id)
    vi.mocked(bdPollData).mockResolvedValueOnce({
      openIssues: [{ ...parent, title: 'Renamed' }, row],
      closedIssues: [{ ...child, status: 'closed', priority: 'p1', title: 'Done' }], readyIssues: [],
    })
    await fetchPollData()
    expect(selectedIssue.value).toMatchObject({
      comments, parent: { title: 'Renamed' }, children: [{ id: child.id, title: 'Done', status: 'closed', priority: 'p1' }],
    })
    expect(bdShow).toHaveBeenCalledTimes(1)
  })

  it('updates unselected comment counts on poll and list reads without updated_at changes', async () => {
    const { issues, fetchPollData, fetchIssues } = useIssues()
    const row = makeIssue('a-1')
    issues.value = [{ ...row, commentCount: 0 }]
    vi.mocked(bdPollData).mockResolvedValueOnce({
      openIssues: [{ ...row, commentCount: 1 }], closedIssues: [], readyIssues: [],
    })
    await fetchPollData()
    expect(issues.value[0]?.commentCount).toBe(1)
    vi.mocked(bdList).mockResolvedValueOnce([{ ...row, commentCount: 2 }])
    await fetchIssues()
    expect(issues.value[0]?.commentCount).toBe(2)
    expect(bdShow).not.toHaveBeenCalled()
  })

  it('reloads only the open issue when comment_count changes without updated_at', async () => {
    const { selectIssue, selectedIssue, fetchPollData } = useIssues()
    const row = makeIssue('a-1')
    selectIssue(row)
    const comments = [{ id: 'c', author: 'Lab', content: 'External', createdAt: row.createdAt }]
    vi.mocked(bdShow).mockResolvedValueOnce({ ...row, comments, commentCount: 1 })
    vi.mocked(bdPollData).mockResolvedValueOnce({
      openIssues: [{ ...row, commentCount: 1 }, makeIssue('a-2')], closedIssues: [], readyIssues: [],
    })
    await fetchPollData()
    expect(bdShow).toHaveBeenCalledTimes(1)
    expect(selectedIssue.value?.comments).toEqual(comments)
  })

  it('marks failed and partial reads, keeps known details, and accepts confirmed empty collections', async () => {
    const { fetchIssue, selectIssue, selectedIssue, addComment } = useIssues()
    const row = makeIssue('a-1')
    const comments = [{ id: 'c', author: 'Lab', content: 'Saved', createdAt: row.createdAt }]
    selectIssue({ ...row, comments, blocks: ['down'] })
    vi.mocked(bdShow).mockRejectedValueOnce('unavailable')
      .mockResolvedValueOnce({ ...row, commentsIncomplete: true, dependentsIncomplete: true })
      .mockResolvedValueOnce({ ...row, commentCount: 0, dependentCount: 0 })
    for (let i = 0; i < 2; i++) {
      await fetchIssue(row.id)
      expect(selectedIssue.value).toMatchObject({ comments, blocks: ['down'], commentsIncomplete: true, dependentsIncomplete: true })
    }
    await fetchIssue(row.id)
    expect(selectedIssue.value?.comments).toEqual([])
    expect(selectedIssue.value?.commentsIncomplete).toBeFalsy()
    expect(selectedIssue.value?.blocks).toBeUndefined()
    vi.mocked(bdAddComment).mockRejectedValueOnce('refused')
    expect(await addComment(row.id, 'Rejected')).toBe(false)
  })

  it('merges partial collections by ID without losing details or duplicating entries', async () => {
    const { fetchIssue, selectIssue, selectedIssue } = useIssues()
    const row = makeIssue('a-1')
    const comment = { id: 'c1', author: 'Lab', content: 'First', createdAt: row.createdAt }
    const next = { ...comment, id: 'c2', content: 'Second' }
    const child = makeIssue('a-1.1')
    const another = makeIssue('a-1.2')
    selectIssue({ ...row, comments: [comment], blocks: ['b1', 'b2'], children: [child, another] })
    vi.mocked(bdShow).mockResolvedValueOnce({
      ...row, commentsIncomplete: true, commentCount: 2, comments: [next],
      dependentsIncomplete: true, blocks: ['b2', 'b3'], children: [{ ...another, title: 'Updated' }],
    })
    await fetchIssue(row.id)
    expect(selectedIssue.value).toMatchObject({
      comments: [comment, next], blocks: ['b1', 'b2', 'b3'], children: [child, { ...another, title: 'Updated' }],
    })
  })

  it('removes a confirmed reverse dependency from both sides, including after the next poll', async () => {
    const { issues, fetchIssue, selectedIssue, removeDependency, fetchPollData, dashboard } = useIssues()
    const blocker = makeIssue('a-1')
    const blocked = makeIssue('a-2')
    issues.value = [blocker, blocked]
    vi.mocked(bdShow).mockResolvedValueOnce({ ...blocked, blockedBy: [blocker.id] })
      .mockResolvedValueOnce({ ...blocker, blocks: [blocked.id] })
      .mockResolvedValueOnce(blocker)
    await fetchIssue(blocked.id)
    await fetchIssue(blocker.id)
    vi.mocked(bdRemoveDependency).mockRejectedValueOnce(new Error('refused'))
    expect(await removeDependency(blocked.id, blocker.id)).toBe(false)
    expect(issues.value[1]?.blockedBy).toEqual([blocker.id])
    expect(await removeDependency(blocked.id, blocker.id)).toBe(true)
    expect(bdShow).toHaveBeenLastCalledWith(blocker.id, '/proj/A')
    expect(selectedIssue.value?.blocks).toBeUndefined()
    dashboard.updateFromPollData({ readyIssues: [blocked] })
    expect(dashboard.blockedIssues.value).toEqual([])
    vi.mocked(bdPollData).mockResolvedValueOnce({
      openIssues: [blocker, { ...blocked, updatedAt: '2025-01-02' }], closedIssues: [], readyIssues: [blocked],
    })
    await fetchPollData()
    expect(dashboard.stats.value).toMatchObject({ blocked: 0, ready: 1 })
    dashboard.clearStats()
  })

  it('ignores a late response from the previously selected issue', async () => {
    const { fetchIssue, selectIssue, selectedIssue } = useIssues()
    const stale = makeDeferred<Issue>()
    vi.mocked(bdShow).mockReturnValueOnce(stale.promise)
    const first = fetchIssue('a-1')
    selectIssue(makeIssue('a-2'))
    stale.resolve(makeIssue('a-1'))
    await first
    expect(selectedIssue.value?.id).toBe('a-2')
  })
})

describe('fetchIssue — stale-path guard', () => {
  beforeEach(() => {
    beadsPathRef.value = '/proj/A'
    resetForTests()
    vi.mocked(bdShow).mockReset()
  })

  it('returns null and does not write selectedIssue when path changes mid-flight', async () => {
    const { promise: ipcPromise, resolve: resolveShow } = makeDeferred<Issue | null>()
    vi.mocked(bdShow).mockReturnValue(ipcPromise)

    const { fetchIssue, selectedIssue } = useIssues()
    const promise = fetchIssue('a-1')
    beadsPathRef.value = '/proj/B'

    resolveShow(makeIssue('a-1'))
    const result = await promise

    expect(result).toBeNull()
    expect(selectedIssue.value).toBeNull()
  })
})

describe('closeIssue', () => {
  beforeEach(() => {
    resetForTests()
    vi.clearAllMocks()
  })

  it('distinguishes a refused write from a confirmed close followed by a failed dependent read', async () => {
    const { issues, closeIssue, error } = useIssues()
    issues.value = [{ ...makeIssue('child'), blockedBy: ['parent'] }]
    vi.mocked(bdClose).mockRejectedValueOnce('refused')
    expect(await closeIssue('parent')).toBe(false)
    expect(error.value).toBe('refused')
    vi.mocked(bdClose).mockResolvedValueOnce([])
    expect(await closeIssue('parent')).toBe(false)
    expect(error.value).toBe('notifications.issue.closeUnconfirmed')
    expect(bdList).not.toHaveBeenCalled()
    vi.mocked(bdClose).mockResolvedValueOnce([{ id: 'parent', status: 'closed' }])
    vi.mocked(bdList).mockResolvedValueOnce([makeIssue('parent', 'closed'), makeIssue('child')])
    vi.mocked(bdShow).mockRejectedValueOnce('refresh refused')
    expect(await closeIssue('parent')).toBe(true)
    expect(error.value).toContain('refresh refused')
  })
})

describe('gate links from list and show', () => {
  beforeEach(() => {
    resetForTests()
    beadsPathRef.value = '/test/project'
    vi.clearAllMocks()
  })

  it('updates gates and blockers without a task timestamp change, including warm snapshots and late show', async () => {
    const { fetchPollData, applyWarmUpSnapshot, fetchIssue, selectIssue, selectedIssue, issues } = useIssues()
    const stale = { ...makeIssue('task'), blockedBy: ['timer', 'other'] }
    applyWarmUpSnapshot({ issues: [stale], readyIssues: [] })
    selectIssue(stale)
    const deferred = makeDeferred<Issue>()
    vi.mocked(bdShow).mockReturnValueOnce(deferred.promise)
    const pending = fetchIssue('task')
    const updated = { ...makeIssue('task'), gates: [{ id: 'timer', status: 'closed', kind: 'timer' }], blockedBy: ['other'] }
    vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: [updated], closedIssues: [], readyIssues: [] })
    await fetchPollData({ fresh: true })
    expect(bdPollData).toHaveBeenCalledWith('/test/project', true)
    deferred.resolve({ ...makeIssue('task'), gates: [{ id: 'timer', status: 'open' }] })
    await pending
    expect(selectedIssue.value?.gates).toEqual(updated.gates)
    expect(issues.value[0]?.blockedBy).toEqual(['other'])
    vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: [{ ...makeIssue('task'), gates: [], dependencyCount: 0 }], closedIssues: [], readyIssues: [] })
    await fetchPollData()
    expect(selectedIssue.value?.gates).toEqual([])
    expect(selectedIssue.value?.blockedBy).toBeUndefined()
    expect(bdShow).toHaveBeenCalledTimes(1)
  })

  it('does not interpret sparse detail as removal of a gate', async () => {
    const { issues, fetchIssue } = useIssues()
    const gates = [{ id: 'human', kind: 'human', status: 'open' }]
    issues.value = [{ ...makeIssue('t'), gates, blockedBy: ['human'] }]
    vi.mocked(bdShow).mockResolvedValueOnce(makeIssue('t'))
    await fetchIssue('t')
    expect(issues.value[0]?.gates).toEqual(gates)
    expect(issues.value[0]?.blockedBy).toEqual(['human'])
  })
})

it('prevents ordinary issue actions from bypassing the gate decision', async () => {
  resetForTests()
  vi.clearAllMocks()
  const { issues, updateIssue, closeIssue, deleteIssue } = useIssues()
  issues.value = [{ ...makeIssue('gate'), type: 'gate' }]
  expect(await updateIssue('gate', { status: 'closed' })).toBeNull()
  expect(await closeIssue('gate')).toBe(false)
  expect(await deleteIssue('gate')).toBe(false)
  expect(bdUpdate).not.toHaveBeenCalled()
  expect(bdClose).not.toHaveBeenCalled()
  expect(bdDelete).not.toHaveBeenCalled()
})

describe('gate verification reads', () => {
  beforeEach(() => {
    resetForTests()
    vi.clearAllMocks()
  })

  it('keeps ordinary and gate blockers through sparse list and show, marking borrowed gates stale', async () => {
    const { issues, selectIssue, fetchPollData, fetchIssue, selectedIssue, fetchIssues } = useIssues()
    const task = { ...makeIssue('t'), gates: [{ id: 'g', status: 'open' }], blockedBy: ['g', 'ordinary'] }
    issues.value = [task]
    selectIssue(task)
    const sparse = { ...makeIssue('t'), dependencyCount: 2 }
    vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: [{ ...sparse }], closedIssues: [], readyIssues: [] })
    await fetchPollData({ fresh: true })
    expect(selectedIssue.value).toMatchObject({ gatesStale: true, blockedBy: ['g', 'ordinary'] })
    vi.mocked(bdShow).mockResolvedValueOnce({ ...sparse })
    expect(await fetchIssue('t')).toMatchObject({ gatesStale: true, blockedBy: ['g', 'ordinary'] })
    vi.mocked(bdList).mockResolvedValueOnce([{ ...sparse }])
    await fetchIssues()
    expect(issues.value[0]).toMatchObject({ gatesStale: true, blockedBy: ['g', 'ordinary'] })
    vi.mocked(bdShow).mockResolvedValueOnce({ ...sparse, gates: [], dependencyCount: 0 })
    const fresh = await fetchIssue('t')
    expect(fresh?.gatesStale).toBeFalsy()
    expect(fresh?.blockedBy).toBeUndefined()
  })

  it('keeps the selected card on an empty verification show', async () => {
    const { selectIssue, fetchIssue, selectedIssue } = useIssues()
    selectIssue(makeIssue('t'))
    vi.mocked(bdShow).mockResolvedValueOnce(null)
    expect(await fetchIssue('t', { preserveSelection: true })).toBeNull()
    expect(selectedIssue.value?.id).toBe('t')
  })

  it('arms the local write cooldown and differentiates a superseded read from a failed read', async () => {
    const { fetchPollData } = useIssues()
    const notify = vi.fn()
    const onSuperseded = vi.fn()
    setLocalWriteNotifier(notify)
    try {
      const slow = makeDeferred<PollData>()
      const data = { openIssues: [], closedIssues: [], readyIssues: [] }
      vi.mocked(bdPollData).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(data)
      const pending = fetchPollData({ fresh: true, afterWrite: true, onSuperseded })
      expect(notify).toHaveBeenCalledOnce()
      await fetchPollData({ fresh: true })
      slow.resolve(data)
      expect(await pending).toBeNull()
      expect(onSuperseded).toHaveBeenCalledOnce()
      expect(notify).toHaveBeenCalledOnce()
    } finally { setLocalWriteNotifier(null) }
  })

  it('refuses ordinary relationship mutations involving a gate in either direction', async () => {
    const { issues, addRelation, removeRelation, addDependency, removeDependency } = useIssues()
    issues.value = [{ ...makeIssue('g'), type: 'gate' }, makeIssue('t')]
    expect(await addRelation('g', 't', 'related')).toBe(false)
    expect(await removeRelation('t', 'g')).toBe(false)
    expect(await addDependency('t', 'g')).toBe(false)
    expect(await removeDependency('g', 't')).toBe(false)
    for (const command of [bdAddRelation, bdRemoveRelation, bdAddDependency, bdRemoveDependency]) expect(command).not.toHaveBeenCalled()
    expect(await addRelation('t', 'other', 'related')).toBe(true)
  })
})

describe('issue dates and overdue selection', () => {
  const dueAt = '2020-03-03T01:00:00Z'
  const child = { ...makeIssue('a-1.1', 'deferred'), dueAt, deferUntil: null }
  beforeEach(() => {
    resetForTests()
    beadsPathRef.value = '/test/project'
    vi.mocked(bdIssueDate).mockReset()
  })

  it('uses the exact dashboard IDs and refreshes the card without updatedAt changes', async () => {
    const api = useIssues()
    const parent = { ...makeIssue('a-1'), type: 'epic', dueAt: null }
    const rows = [parent, { ...child }, { ...child, id: 'g-1', type: 'gate' }]
    vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: rows, closedIssues: [], readyIssues: [] })
    api.dashboard.updateFromPollData((await api.fetchPollData())!)
    api.overdueOnly.value = true
    expect([...api.overdue.value.ids]).toEqual([child.id])
    expect(api.groupedIssues.value[0]?.epic).toBeNull()
    api.selectIssue({ ...child })
    const pending = makeDeferred<Issue>()
    vi.mocked(bdShow).mockReturnValueOnce(pending.promise)
    const detail = api.fetchIssue(child.id)
    vi.mocked(bdList).mockResolvedValueOnce([{ ...child, dueAt: null }])
    await api.fetchIssues()
    pending.resolve({ ...child })
    await detail
    expect(api.selectedIssue.value?.dueAt).toBeNull()
    expect(api.filteredIssues.value).toEqual([])
  })

  it('retains both dates from the list on sparse show until a full read clears them', async () => {
    const api = useIssues()
    const dated = { ...child, deferUntil: '2035-02-01T01:00:00Z' }
    const cleared = { ...child, dueAt: null, deferUntil: null }
    api.issues.value = [dated]
    vi.mocked(bdShow).mockResolvedValueOnce({ ...cleared })
    await api.fetchIssue(child.id)
    expect(api.selectedIssue.value).toMatchObject(dated)
    vi.mocked(bdList).mockResolvedValueOnce([cleared])
    await api.fetchIssues()
    expect(api.selectedIssue.value).toMatchObject({ dueAt: null, deferUntil: null })
  })

  it('counts all epic children without previewing non-overdue work', () => {
    const api = useIssues()
    api.issues.value = [{ ...makeIssue('a-1'), type: 'epic', dueAt }, { ...child },
      makeIssue('a-1.2', 'in_progress'), makeIssue('a-1.3', 'closed')]
    api.dashboard.updateFromPollData({ readyIssues: [] })
    api.overdueOnly.value = true
    const group = api.groupedIssues.value.find(g => g.epic?.id === 'a-1')!
    expect(group.childCount).toBe(3)
    expect(group.closedChildCount).toBe(1)
    expect(group.inProgressChild).toBeUndefined()
    expect(group.children.map(c => c.id)).toEqual([child.id])
  })

  it('does not rewrite an untouched minute, or overwrite a later external change', async () => {
    const api = useIssues()
    api.selectIssue({ ...child, dueAt: '2026-11-01T01:30:42-05:00' })
    const dates = useIssueDates(beadsPathRef, api.selectedIssue, vi.fn(), vi.fn())
    dates.edit('due')
    await dates.save()
    expect(dates.state.field).toBeNull()
    dates.edit('due')
    dates.quickPick(1)
    api.selectedIssue.value!.dueAt = '2026-11-01T01:30:42-04:00'
    await dates.save()
    expect(dates.state.error).toBe('dates.unknown')
    expect(bdIssueDate).not.toHaveBeenCalled()
  })

  it('preserves quick-pick seconds and the instant across a repeated hour', async () => {
    const api = useIssues()
    api.selectIssue({ ...child })
    const dates = useIssueDates(beadsPathRef, api.selectedIssue, vi.fn().mockResolvedValue(null), vi.fn())
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-01T01:30:42-04:00'))
    try {
      dates.edit('due')
      dates.quickPick(1)
      await dates.save()
      const action = vi.mocked(bdIssueDate).mock.calls[0]![2]
      expect('at' in action && Date.parse(action.at)).toBe(Date.parse('2026-11-01T01:30:42-05:00'))
    } finally { clock.mockRestore() }
  })

  it('returns to the editable input when confirmation outlives the chosen return', async () => {
    const api = useIssues()
    api.selectIssue({ ...child })
    const dates = useIssueDates(beadsPathRef, api.selectedIssue, vi.fn(), vi.fn())
    dates.edit('defer')
    dates.quickPick(1)
    const input = dates.state.input
    await dates.save()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 7200000)
    try {
      await dates.submit(dates.state.pending!)
      expect(dates.state).toMatchObject({ field: 'defer', input, pending: null, error: 'dates.past' })
      expect(bdIssueDate).not.toHaveBeenCalled()
    } finally { clock.mockRestore() }
  })

  it.each([false, true])('invalidates superseded Ready unless a newer snapshot was published: %s', async (newer) => {
    const api = useIssues()
    api.selectIssue({ ...child })
    api.dashboard.updateFromPollData({ readyIssues: [child] })
    const pending = makeDeferred<PollData>()
    vi.mocked(bdIssueDate).mockResolvedValueOnce({ ...child, dueAt: null })
    vi.mocked(bdPollData).mockReturnValueOnce(pending.promise)
    const dates = useIssueDates(beadsPathRef, api.selectedIssue, api.fetchPollData, api.dashboard.updateFromPollData)
    const write = dates.submit({ kind: 'clearDue' })
    await Promise.resolve()
    vi.mocked(bdList).mockResolvedValueOnce([{ ...child, dueAt: null }])
    await api.fetchIssues()
    if (newer) api.dashboard.updateFromPollData({ readyIssues: [makeIssue('new')] })
    pending.resolve({ openIssues: [], closedIssues: [], readyIssues: [] })
    await write
    expect(api.dashboard.error.value).toBe(newer ? null : 'dates.unknown')
    expect(api.dashboard.readyIssues.value.map(i => i.id)).toEqual(newer ? ['new'] : [])
    expect(bdIssueDate).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])('queues one wake behind a running poll unless the project changes: %s', async (switchProject) => {
    const path = ref('a')
    const pending = ref(false)
    const busy = ref(false)
    const first = makeDeferred<void>()
    const poll = vi.fn(async () => {
      busy.value = true
      try { await first.promise } finally { busy.value = false }
    })
    const scheduler = usePollScheduler(poll)
    watchDeferredWake(path, pending, busy, scheduler.requestImmediatePoll)
    scheduler.requestImmediatePoll()
    pending.value = true
    if (switchProject) path.value = 'b'
    first.resolve()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(poll).toHaveBeenCalledTimes(switchProject ? 1 : 2)
    expect(scheduler.stats.skipped).toBe(0)
    scheduler.stop()
  })

  it('keeps input on failure, never retries a write and does not infer Ready', async () => {
    const api = useIssues()
    api.selectIssue({ ...child })
    const dates = useIssueDates(beadsPathRef, api.selectedIssue, api.fetchPollData, api.dashboard.updateFromPollData)
    dates.edit('due')
    dates.state.input = '2030-01-02T03:04'
    vi.mocked(bdIssueDate).mockRejectedValueOnce(new Error('refused'))
    vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: [{ ...child }], closedIssues: [], readyIssues: null, readyError: 'unavailable' })
    await dates.save()
    expect(dates.state.error).toContain('refused')
    expect(dates.state.input).toBe('2030-01-02T03:04')
    expect(api.dashboard.error.value).toBe('unavailable')
    expect(bdIssueDate).toHaveBeenCalledTimes(1)
    expect(bdPollData).toHaveBeenLastCalledWith('/test/project', true)
  })

  it('rejects past returns, cancels claim warnings and ignores a late write after A → B → A', async () => {
    const api = useIssues()
    api.selectIssue({ ...child, status: 'in_progress' })
    const update = vi.fn()
    const poll = vi.fn()
    const dates = useIssueDates(beadsPathRef, api.selectedIssue, poll, update)
    await dates.submit({ kind: 'defer', at: dueAt })
    expect(dates.state.error).toBe('dates.past')
    await dates.submit({ kind: 'indefinite' })
    expect(dates.state.pending).not.toBeNull()
    dates.cancel()
    expect(bdIssueDate).not.toHaveBeenCalled()
    const pending = makeDeferred<Issue>()
    vi.mocked(bdIssueDate).mockReturnValueOnce(pending.promise)
    const write = dates.submit({ kind: 'clearDue' })
    beadsPathRef.value = '/other'
    beadsPathRef.value = '/test/project'
    pending.resolve({ ...child })
    await write
    expect(poll).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(dates.state.busy).toBe(false)
  })
})

describe('date poll reconciliation', () => {
  it('updates dates without updatedAt, keeps partial values and accepts confirmed removal', async () => {
    resetForTests()
    const api = useIssues()
    const row = { ...makeIssue('a-1'), dueAt: null, deferUntil: null }
    const dueAt = '2020-03-03T01:00:00Z'
    const poll = async (item: Issue) => {
      vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: [item], closedIssues: [], readyIssues: [] })
      api.dashboard.updateFromPollData((await api.fetchPollData())!)
    }
    await poll({ ...row })
    api.selectIssue({ ...row })
    await poll({ ...row, dueAt })
    expect(api.selectedIssue.value?.dueAt).toBe(dueAt)
    expect(api.overdue.value.ids.has(row.id)).toBe(true)
    await poll({ ...row, listIncomplete: true })
    expect(api.listIncomplete.value).toBe(true)
    expect(api.selectedIssue.value?.dueAt).toBe(dueAt)
    await poll({ ...row })
    expect(api.listIncomplete.value).toBe(false)
    expect(api.selectedIssue.value?.dueAt).toBeNull()
    expect(api.overdue.value.ids.size).toBe(0)
  })
})

describe('metadata filtering', () => {
  beforeEach(() => {
    resetForTests()
    vi.clearAllMocks()
  })

  it('includes hidden rows in the preview and global search but not the ordinary list', () => {
    const filters = ref(useFilters().filters.value)
    const hidden = { ...makeIssue('hidden'), labels: ['private'], metadata: '{"stage":"review"}' }
    excludedLabels.push('private')
    vi.stubGlobal('useFilters', () => ({ ...useFilters(), filters }))
    try {
      const api = useIssues()
      api.issues.value = [hidden, { ...hidden, id: 'system', type: 'gate' }]
      api.dashboard.updateFromPollData({ readyIssues: [] })
      api.metadataConditions.value = [{ key: 'stage', value: 'review' }]
      expect(api.dashboard.visibleIssues.value).toEqual([])
      expect([...api.metadataIndex.value.keys()]).toEqual(['hidden'])
      expect(api.filteredIssues.value).toEqual([])
      filters.value.search = 'hidden'
      expect(api.filteredIssues.value).toEqual([hidden])
    } finally {
      vi.unstubAllGlobals()
      excludedLabels.length = 0
    }
  })

  it('keeps full epic progress while limiting the working child preview to matches', () => {
    const api = useIssues()
    const metadata = '{"stage":"review"}'
    const epic = { ...makeIssue('a-1'), type: 'epic', metadata }
    const child = { ...makeIssue('a-1.2', 'in_progress'), metadata }
    api.issues.value = [epic, makeIssue('a-1.1', 'in_progress'), child, makeIssue('a-1.3', 'closed')]
    api.metadataConditions.value = [{ key: 'stage' }]
    expect(api.groupedIssues.value).toMatchObject([{
      epic, children: [child], childCount: 3, closedChildCount: 1, inProgressChild: { id: child.id },
    }])
    api.issues.value[2]!.metadata = undefined
    expect(api.groupedIssues.value[0]?.inProgressChild).toBeUndefined()
  })

  it('intersects before pagination without restoring a nonmatching epic or starting a read', async () => {
    const api = useIssues()
    const children = Array.from({ length: 60 }, (_, i) => ({ ...makeIssue(`a-1.${i}`), metadata: '{"stage":"review"}' }))
    api.issues.value = [{ ...makeIssue('a-1'), type: 'epic' }, ...children, { ...makeIssue('gate'), type: 'gate', metadata: '{"stage":"review"}' }]
    api.dashboard.updateFromPollData({ readyIssues: [children[0]!, makeIssue('other')] })
    api.loadMore()
    api.metadataConditions.value = [{ key: 'stage', value: 'review' }]
    await Promise.resolve()
    expect(api.metadataIndex.value.size).toBe(61)
    expect(api.filteredIssues.value).toHaveLength(60)
    expect(api.paginatedIssues.value).toHaveLength(50)
    expect(api.groupedIssues.value.every(group => !group.epic)).toBe(true)
    api.readyOnly.value = true
    expect(api.filteredIssues.value.map(i => i.id)).toEqual(['a-1.0'])
    expect(bdList).not.toHaveBeenCalled()
    expect(bdPollData).not.toHaveBeenCalled()
    api.clearIssues()
    expect(api.metadataConditions.value).toEqual([])
    expect(api.metadataIndex.value.size).toBe(0)
  })

  it('reconciles list, poll, cache, sparse show, partial and project changes without updatedAt', async () => {
    const api = useIssues()
    const row = makeIssue('x')
    api.applyWarmUpSnapshot({ issues: [row], readyIssues: [] })
    api.dashboard.updateFromPollData({ readyIssues: [] })
    api.metadataConditions.value = [{ key: 'x', value: '2' }]
    expect(api.listIncomplete.value).toBe(true)
    api.selectIssue({ ...row })
    const metadata = '{"x":2}'
    vi.mocked(bdList).mockResolvedValueOnce([{ ...row, metadata }])
    await api.fetchIssues()
    expect(api.filteredIssues.value).toHaveLength(1)
    expect(api.selectedIssue.value?.metadata).toBe(metadata)
    vi.mocked(bdShow).mockResolvedValueOnce({ ...row })
    await api.fetchIssue(row.id)
    expect(api.filteredIssues.value).toHaveLength(1)
    for (const listIncomplete of [true, false]) {
      vi.mocked(bdPollData).mockResolvedValueOnce({ openIssues: [{ ...makeIssue('x'), listIncomplete }], closedIssues: [], readyIssues: [] })
      await api.fetchPollData()
      expect(api.filteredIssues.value).toHaveLength(listIncomplete ? 1 : 0)
    }
    const { beginProjectSwitch, endProjectSwitch } = await import('~/composables/useIssues')
    beginProjectSwitch()
    expect(api.metadataConditions.value).toEqual([])
    expect(api.metadataIndex.value.size).toBe(0)
    await endProjectSwitch()
  })
})
