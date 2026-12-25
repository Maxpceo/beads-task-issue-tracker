import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import type { Issue } from '~/types/issue'
import type { StatusMeta } from '~/composables/useStatuses'
import type { ExclusionFilters } from '~/composables/useExclusionFilters'
import { computeInProgressKpiStatuses, computeWorkflowStatuses } from '~/utils/workflow-statuses'
import { groupOwners } from '~/utils/owners'
import { makeDeferred } from '../helpers/deferred'

// Reactive beadsPath — allows mutating mid-promise to simulate project switch
const beadsPathRef = ref('/proj/A')

vi.mock('~/composables/useBeadsPath', () => ({
  useBeadsPath: () => ({ beadsPath: beadsPathRef, hasStoredPath: ref(true) }),
}))

vi.mock('~/utils/bd-api', () => ({
  bdMergeSlot: vi.fn(),
  bdReady: vi.fn().mockResolvedValue([]),
  logFrontend: vi.fn().mockReturnValue(Promise.resolve()),
}))

vi.mock('~/utils/issue-helpers', { spy: true })

const statuses = ref<StatusMeta[]>([])
const exclusions = ref<ExclusionFilters>({ status: [], priority: [], type: [], labels: [], assignee: [] })
vi.mock('~/composables/useStatuses', () => ({ useStatuses: () => ({ statuses }) }))
vi.mock('~/composables/useExclusionFilters', () => ({ useExclusionFilters: () => ({ exclusions }) }))

import { bdMergeSlot, bdReady, logFrontend } from '~/utils/bd-api'
import { computeStatsFromIssues, filterIssues } from '~/utils/issue-helpers'

const { useDashboard } = await import('~/composables/useDashboard')

function makeIssue(id: string): Issue {
  return {
    id,
    title: `Issue ${id}`,
    description: '',
    status: 'open',
    priority: 'p2',
    type: 'task',
    labels: [],
    comments: [],
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  }
}

describe('useDashboard', () => {
  beforeEach(() => {
    beadsPathRef.value = '/proj/A'
    statuses.value = []
    exclusions.value = { status: [], priority: [], type: [], labels: [], assignee: [] }
    vi.mocked(bdReady).mockReset()
    vi.mocked(bdMergeSlot).mockReset()
    useDashboard(ref([])).clearStats()
    vi.mocked(logFrontend).mockClear()
    vi.mocked(computeStatsFromIssues).mockClear()
  })

  it('only skips checks for a confirmed missing slot on complete infrastructure lists', async () => {
    const dashboard = useDashboard(ref([]))
    const poll = { includesInfra: true, openIssues: [makeIssue('a')], closedIssues: [] }
    vi.mocked(bdMergeSlot).mockResolvedValue({ state: 'missing' })
    await dashboard.refreshSlot(poll)
    await dashboard.refreshSlot(poll)
    expect(bdMergeSlot).toHaveBeenCalledTimes(1)
    await dashboard.refreshSlot({ ...poll, includesInfra: false })
    await dashboard.refreshSlot({ ...poll, openIssues: [{ ...makeIssue('a'), listIncomplete: true }] })
    expect(bdMergeSlot).toHaveBeenCalledTimes(3)
    exclusions.value.labels = ['gt:slot']
    vi.mocked(bdMergeSlot).mockResolvedValueOnce({ state: 'held', holder: 'real' })
    await dashboard.refreshSlot({ ...poll, openIssues: [{ ...makeIssue('a-merge-slot'), labels: ['gt:slot'], assignee: 'wrong' }] })
    expect(dashboard.holder.value).toBe('real')
    await dashboard.refreshSlot(poll)
    expect(dashboard.slot.value.state).toBe('missing')
    beadsPathRef.value = '/proj/B'
    await dashboard.refreshSlot(poll)
    expect(bdMergeSlot).toHaveBeenCalledTimes(6)
  })

  it('excludes system and hidden issues before grouping owners', () => {
    const rows = [makeIssue('a'), { ...makeIssue('b'), type: 'gate' }, { ...makeIssue('slot'), labels: ['gt:slot'] }]
    exclusions.value.labels = ['gt:slot']
    const dashboard = useDashboard(ref(rows))
    dashboard.updateFromPollData({ readyIssues: [] })
    expect(dashboard.visibleIssues.value?.map(row => row.id)).toEqual(['a'])
  })

  it('counts only non-closed assignments and drops the last owner without clearing issue history', () => {
    const rows = ref([
      { ...makeIssue('a'), assignee: 'alice', status: 'blocked' },
      { ...makeIssue('b'), assignee: 'alice', status: 'closed', leaseExpiresAt: '2026-01-01T00:00:00Z' },
      { ...makeIssue('c'), assignee: 'bob', status: 'closed' },
    ])
    const dashboard = useDashboard(rows)
    dashboard.updateFromPollData({ readyIssues: [] })
    const owners = () => groupOwners(dashboard.visibleIssues.value ?? [], Date.parse('2026-02-01T00:00:00Z'))
    expect(owners()).toEqual([{ name: 'alice', total: 1, expired: 0, unknown: 1 }])

    rows.value[0]!.status = 'closed'
    expect(owners()).toEqual([])
    expect(dashboard.visibleIssues.value?.map(issue => issue.assignee)).toEqual(['alice', 'alice', 'bob'])
  })

  it('ignores a late slot after A→B→A and distinguishes a refusal from absence', async () => {
    const pending = makeDeferred<{ state: 'held'; holder: string }>()
    vi.mocked(bdMergeSlot).mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ state: 'missing' }).mockRejectedValueOnce('denied')
    const dashboard = useDashboard(ref([]))
    const old = dashboard.refreshSlot()
    beadsPathRef.value = '/proj/B'
    beadsPathRef.value = '/proj/A'
    pending.resolve({ state: 'held', holder: 'other' })
    await old
    expect(dashboard.holder.value).toBeUndefined()
    await dashboard.refreshSlot()
    expect(dashboard.slot.value.state).toBe('missing')
    await dashboard.refreshSlot()
    expect(dashboard.slot.value.state).toBe('error')
  })

  it('uses the late project catalog for KPI counts, the sidebar and the filtered list without another poll', () => {
    const rows = ['review', 'acceptance', 'inreview', 'archived'].map(status => ({ ...makeIssue(status), status }))
    rows.push({ ...makeIssue('blocked'), status: 'review', blockedBy: ['other'] })
    rows.push({ ...makeIssue('hidden'), status: 'review', labels: ['gt:slot'] })
    exclusions.value.labels = ['gt:slot']
    const { updateFromPollData, stats, inProgressIssues, blockedIssues } = useDashboard(ref(rows))
    updateFromPollData({ readyIssues: [] })
    expect(stats.value?.inProgress).toBe(0)
    statuses.value = ['review', 'acceptance', 'inreview', 'blocked', 'archived'].map(name => ({
      name, category: name === 'archived' ? 'done' : 'wip', label: name, isBuiltIn: name === 'blocked',
    }))
    const filters = { status: computeInProgressKpiStatuses(statuses.value), priority: [], type: [], assignee: [], labels: [], search: '' }
    expect(stats.value).toMatchObject({ inProgress: 2, inReview: 1, blocked: 1, workflow: 4, closed: 1 })
    expect(inProgressIssues.value.map(i => i.id)).toEqual(['review', 'acceptance'])
    expect(blockedIssues.value.map(i => i.id)).toEqual(['blocked'])
    expect(filterIssues(rows, filters, exclusions.value)).toEqual(inProgressIssues.value)
    expect(filterIssues(rows, { ...filters, status: [] }, exclusions.value, computeWorkflowStatuses(statuses.value))).toHaveLength(4)

    exclusions.value.status.push('acceptance')
    expect(stats.value?.inProgress).toBe(1)
    expect(filterIssues(rows, filters, exclusions.value)).toEqual(inProgressIssues.value)
    expect(inProgressIssues.value.map(i => i.id)).toEqual(['review'])
    beadsPathRef.value = '/proj/B'
    expect(stats.value).toBeNull()
    expect(inProgressIssues.value).toEqual([])
  })

  it('drops closed rows from the sidebar and counts when a dialog replaces the issue list', () => {
    statuses.value = [
      { name: 'review', label: 'REVIEW', category: 'wip', isBuiltIn: false },
      { name: 'closed', label: 'CLOSED', category: 'done', isBuiltIn: true },
    ]
    const issues = ref([
      { ...makeIssue('working'), status: 'review' },
      { ...makeIssue('blocked'), status: 'blocked' },
    ])
    const { updateFromPollData, stats, inProgressIssues, blockedIssues } = useDashboard(issues)
    updateFromPollData({ readyIssues: [] })
    expect(inProgressIssues.value).toHaveLength(1)
    expect(blockedIssues.value).toHaveLength(1)
    issues.value = issues.value.map(issue => ({ ...issue, status: 'closed' }))
    expect(inProgressIssues.value).toEqual([])
    expect(blockedIssues.value).toEqual([])
    expect(stats.value).toMatchObject({ inProgress: 0, blocked: 0, closed: 2 })
  })

  it('removes system records from both Ready sources without recomputing eligibility', async () => {
    const task = makeIssue('ordinary')
    const event = { ...makeIssue('system'), type: 'event' }
    const rows = [task, event]
    const { fetchStats, updateFromPollData, readyIssues, stats } = useDashboard(ref(rows))
    vi.mocked(bdReady).mockResolvedValueOnce(rows)
    await fetchStats()
    expect(readyIssues.value).toEqual([task])
    expect(stats.value?.ready).toBe(1)
    updateFromPollData({ readyIssues: [event] })
    expect(readyIssues.value).toEqual([])
    expect(stats.value?.ready).toBe(0)
  })

  it('uses the same CLI rows and live exclusions for a direct refresh, poll and Ready selection', async () => {
    const task = makeIssue('ordinary')
    const hidden = { ...makeIssue('hidden'), labels: ['gt:slot'] }
    const waiting = makeIssue('waiting')
    const rows = ref([task, hidden, waiting, makeIssue('other')])
    const page = useDashboard(rows)
    const dialog = useDashboard(rows)
    const filters = { status: [], priority: [], type: [], assignee: [], labels: [], search: '' }
    const selected = () => filterIssues(rows.value, filters, exclusions.value, [], page.readyIssues.value)
    exclusions.value.labels = ['gt:slot']
    vi.mocked(bdReady).mockResolvedValueOnce([task, hidden])
    await dialog.fetchStats()
    expect(selected()).toEqual([task])
    expect(page.stats.value?.ready).toBe(1)
    page.updateFromPollData({ readyIssues: [task, hidden] })
    expect(selected()).toEqual([task])
    page.updateFromPollData({ readyIssues: [task, hidden, waiting] })
    expect(selected()).toEqual([task, waiting])
    expect(page.stats.value?.ready).toBe(2)
    exclusions.value.labels = []
    expect(selected()).toEqual([task, hidden, waiting])
    expect(page.stats.value?.ready).toBe(3)
    filters.search = 'other'
    expect(selected()).toEqual([makeIssue('other')])
  })

  it('distinguishes a rejected query from a confirmed empty list and clears the error on recovery', async () => {
    const page = useDashboard(ref([makeIssue('a')]))
    vi.mocked(bdReady).mockRejectedValueOnce('direct failure')
    await page.fetchStats()
    expect(page.error.value).toBe('direct failure')
    expect(page.stats.value).toMatchObject({ total: 1, ready: null })
    page.updateFromPollData({ readyIssues: null, readyError: 'poll failure' })
    expect(page.error.value).toBe('poll failure')
    expect(page.stats.value?.ready).toBeNull()
    page.updateFromPollData({ readyIssues: [] })
    expect(page.error.value).toBeNull()
    expect(page.stats.value?.ready).toBe(0)
  })

  // Race success-path: path changes after bdReady resolves — readyIssues must not be overwritten
  it('does not write readyIssues when path changes mid-flight', async () => {
    const { promise: ipcPromise, resolve: resolveReady } = makeDeferred<Issue[]>()
    vi.mocked(bdReady).mockReturnValue(ipcPromise)

    const { fetchStats, readyIssues } = useDashboard(ref([makeIssue('a-1')]))

    const promise = fetchStats()

    // Simulate project switch while bdReady is in-flight
    beadsPathRef.value = '/proj/B'

    resolveReady([makeIssue('a-ready-1'), makeIssue('a-ready-2')])
    await promise

    // readyIssues must not be set to stale A project data
    expect(readyIssues.value).toEqual([])
    expect(vi.mocked(logFrontend)).toHaveBeenCalledWith(
      'debug',
      expect.stringContaining('[fetchStats] bail'),
    )
  })

  // Inverse: fetchStats works normally when path does NOT change
  it('sets readyIssues normally when path is unchanged', async () => {
    const readyData = [makeIssue('a-ready-1')]
    vi.mocked(bdReady).mockResolvedValue(readyData)

    const { fetchStats, readyIssues } = useDashboard(ref([makeIssue('a-1')]))
    await fetchStats()

    expect(readyIssues.value).toEqual(readyData)
  })

  // Error-path bail: bdReady rejects after switch — error.value must stay null
  it('suppresses error and returns when bdReady rejects after path switch', async () => {
    let rejectReady!: (e: Error) => void
    vi.mocked(bdReady).mockReturnValue(
      new Promise((_, r) => { rejectReady = r }),
    )

    const { fetchStats, error } = useDashboard(ref([]))
    const promise = fetchStats()

    beadsPathRef.value = '/proj/B'
    rejectReady(new Error('network error'))
    await promise

    expect(error.value).toBeNull()
    expect(vi.mocked(logFrontend)).toHaveBeenCalledWith(
      'warn',
      expect.stringContaining('[fetchStats] suppressed stale-path error'),
    )
  })

  // stats.value must not be overwritten by a stale fetch — guard must precede mutation
  it('does not call computeStatsFromIssues when path changes mid-flight', async () => {
    const { promise: ipcPromise, resolve: resolveReady } = makeDeferred<Issue[]>()
    vi.mocked(bdReady).mockReturnValue(ipcPromise)

    const { fetchStats, stats } = useDashboard(ref([makeIssue('a-1'), makeIssue('a-2')]))
    const promise = fetchStats()
    beadsPathRef.value = '/proj/B'

    resolveReady([])
    await promise
    expect(stats.value).toBeNull()

    // computeStatsFromIssues sits AFTER the path-guard. Stale fetch must bail before
    // computing — otherwise it would overwrite the new project's stats.
    expect(vi.mocked(computeStatsFromIssues)).not.toHaveBeenCalled()
  })

  // isLoading.value must not be reset in finally by a stale fetch while a new fetch is in-flight
  it('does not reset isLoading after stale bail in finally block', async () => {
    const { promise: promiseDeferredA, resolve: resolveA } = makeDeferred<Issue[]>()
    const { promise: promiseDeferredB, resolve: resolveB } = makeDeferred<Issue[]>()

    vi.mocked(bdReady)
      .mockReturnValueOnce(promiseDeferredA)
      .mockReturnValueOnce(promiseDeferredB)

    const { fetchStats, isLoading } = useDashboard(ref([]))

    const promiseA = fetchStats()
    expect(isLoading.value).toBe(true)

    beadsPathRef.value = '/proj/B'
    const promiseB = fetchStats()
    expect(isLoading.value).toBe(true)

    // A bails after switch — finally must NOT reset isLoading because B is in-flight
    resolveA([])
    await promiseA
    expect(isLoading.value).toBe(true)

    // B resolves normally
    resolveB([])
    await promiseB
    expect(isLoading.value).toBe(false)
  })
})
