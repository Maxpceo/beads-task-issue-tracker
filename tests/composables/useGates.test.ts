import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useDashboard } from '~/composables/useDashboard'
import { useGates } from '~/composables/useGates'
import type { PollOptions } from '~/composables/useIssues'
import type { Issue } from '~/types/issue'
import { bdGateCheck, bdGateCreate, bdGateResolve, type GateCheck, type PollData } from '~/utils/bd-api'
import { makeDeferred } from '../helpers/deferred'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string, args?: object) => `${key} ${JSON.stringify(args)}` }) }))
vi.mock('~/utils/bd-api', () => ({ bdGateCheck: vi.fn(), bdGateCreate: vi.fn(), bdGateResolve: vi.fn() }))
vi.mock('~/composables/useBeadsPath', () => ({ useBeadsPath: () => ({ beadsPath: ref('/project') }) }))
vi.mock('~/composables/useStatuses', () => ({ useStatuses: () => ({ statuses: ref([]) }) }))
vi.mock('~/composables/useExclusionFilters', () => ({ useExclusionFilters: () => ({
  exclusions: ref({ status: [], priority: [], type: [], labels: [], assignee: [] }),
}) }))
const check: GateCheck = {
  scope: { generation: 1, directory: '/project/.beads', id: 't' },
  summary: { checked: 3, resolved: 1, errors: 1, escalated: 0, dry_run: true },
  details: 'would resolve', diagnostics: 'gh denied', failed: true,
}
function setup() {
  const path = ref('/project')
  const gate = { id: 'g1', kind: 'human', status: 'open' }
  const issue = { id: 't', gates: [gate] } as Issue
  const selected = ref<Issue | null>(issue)
  const other = { type: 'gate', id: 'timer', status: 'open' } as Issue
  const issues = ref([issue, other])
  const poll = vi.fn<(options: PollOptions) => Promise<PollData | null>>().mockResolvedValue({ openIssues: [issue], closedIssues: [{ ...other, status: 'closed' }], readyIssues: [] })
  const show = vi.fn().mockResolvedValue(issue)
  const dashboard = useDashboard(issues)
  const ready = vi.fn(dashboard.updateFromPollData)
  return { dashboard, ...useGates(path, selected, issues, poll, ready, show), poll, ready, show, path, selected, gate }
}

describe('useGates', () => {
  beforeEach(() => vi.resetAllMocks())

  it('never checks on refresh or cancellation, and requires a new preview before applying', async () => {
    const { act, state, cancel, poll } = setup()
    await act('refresh')
    expect(poll).toHaveBeenCalledWith(expect.objectContaining({ fresh: true, afterWrite: false }))
    await act('apply')
    expect(bdGateCheck).not.toHaveBeenCalled()
    vi.mocked(bdGateCheck).mockResolvedValue(check)
    await act('preview')
    expect(state.result).toBe('')
    expect(state.check?.diagnostics).toBe('gh denied')
    cancel()
    await act('apply')
    expect(bdGateCheck).toHaveBeenCalledTimes(1)
    expect(bdGateCheck).toHaveBeenCalledWith('/project', 't', 'preview')
  })

  it('rechecks the project and reports a confirmed closure separately from GitHub errors', async () => {
    const { act, state, ready } = setup()
    vi.mocked(bdGateCheck).mockResolvedValueOnce(check).mockResolvedValueOnce({ ...check, details: '✓ timer: resolved - expired', summary: { ...check.summary, dry_run: false } })
    await act('preview')
    await act('apply')
    expect(bdGateCheck).toHaveBeenLastCalledWith('/project', 't', 'confirmed', check.scope)
    expect(ready).toHaveBeenCalledOnce()
    expect(state.check?.diagnostics).toBe('gh denied')
    expect(state.result).toContain('timer')
    expect(bdGateResolve).not.toHaveBeenCalled()
  })

  it('keeps input on failure and rereads Ready and detail without retrying', async () => {
    const { act, state, poll, ready, show } = setup()
    state.adding = true
    state.value = '   '
    await act('create')
    state.kind = 'timer'
    state.value = '0'
    await act('create')
    expect(bdGateCreate).not.toHaveBeenCalled()
    state.value = '60'
    vi.mocked(bdGateCreate).mockRejectedValueOnce('denied')
    poll.mockResolvedValueOnce(null)
    await act('create')
    expect(state.value).toBe('60')
    expect(state.error).toContain('gates.unknown')
    expect(state.adding).toBe(true)
    expect(bdGateCreate).toHaveBeenCalledOnce()
    expect(show).toHaveBeenCalledOnce()
    expect(ready).toHaveBeenCalledWith(expect.objectContaining({ readyIssues: null }))
  })

  it.each(['gh:pr', 'gh:run', 'bead'] as const)('rejects a mismatched %s target after creation', async kind => {
    const { act, state, show } = setup()
    Object.assign(state, { adding: true, kind, value: '42' })
    vi.mocked(bdGateCreate).mockResolvedValueOnce('g')
    show.mockResolvedValueOnce({ id: 't', gates: [{ id: 'g', kind, target: '41', status: 'open' }] })
    await act('create')
    expect(state.error).toContain('gates.unknown')
    expect(state.value).toBe('42')
  })

  it('targets a single human and rejects blank overrides and cancellation', async () => {
    const { act, state, gate, cancel, show } = setup()
    state.decision = { ...gate, kind: 'timer' }
    state.reason = ' '
    await act('resolve')
    cancel()
    await act('resolve')
    expect(bdGateResolve).not.toHaveBeenCalled()
    state.decision = gate
    show.mockResolvedValueOnce({ gates: [{ ...gate, status: 'closed' }] })
    await act('resolve')
    expect(bdGateResolve).toHaveBeenCalledWith('/project', 't', 'g1', 'human', true, undefined)
    expect(state.result).toContain('gates.approved')
  })

  it('ignores a late response after switching away and back to the same project', async () => {
    const { act, state, path } = setup()
    const deferred = makeDeferred<GateCheck>()
    vi.mocked(bdGateCheck).mockReturnValueOnce(deferred.promise)
    const pending = act('preview')
    path.value = '/second'
    path.value = '/project'
    deferred.resolve(check)
    await pending
    expect(state.check).toBeNull()
    expect(state.busy).toBe(false)
  })

  it('reconciles an in-flight write on card change but never reopens the old card', async () => {
    const { act, state, gate, selected, show, ready } = setup()
    state.decision = { ...gate, kind: 'gh:pr' }
    state.reason = 'manual exception'
    const pending = act('resolve')
    selected.value = { id: 'other' } as Issue
    await pending
    expect(bdGateResolve).toHaveBeenCalledWith('/project', 't', 'g1', 'gh:pr', true, 'manual exception')
    expect(ready).toHaveBeenCalledOnce()
    expect(show).not.toHaveBeenCalled()
    expect(state.result).toBe('')
  })
})

it('does not report success when Ready is unknown after a verified link', async () => {
  vi.resetAllMocks()
  const { act, state, poll, show } = setup()
  Object.assign(state, { adding: true, kind: 'bead', value: 'other-1' })
  vi.mocked(bdGateCreate).mockResolvedValueOnce('g')
  show.mockResolvedValueOnce({ gates: [{ id: 'g', kind: 'bead', status: 'open', target: 'other-1' }] })
  poll.mockResolvedValueOnce({ openIssues: [], closedIssues: [], readyIssues: null, readyError: 'Ready unavailable' })
  await act('create')
  expect(state.error).toContain('Ready unavailable')
  expect(state.result).toBe('')
  expect(state.value).toBe('other-1')
  expect(bdGateCreate).toHaveBeenCalledOnce()
})

describe('gate reconciliation', () => {
  beforeEach(() => vi.resetAllMocks())

  it('never verifies an override using a cached closed gate and preserves the draft through refresh', async () => {
    const { act, state, show, poll } = setup()
    state.decision = { id: 'g', kind: 'timer', status: 'open' }
    state.reason = 'exception'
    show.mockResolvedValueOnce({ gatesStale: true, gates: [{ id: 'g', status: 'closed' }] })
    await act('resolve')
    expect(state.error).toContain('gates.unknown')
    expect(state.result).toBe('')
    expect(poll).toHaveBeenCalledWith(expect.objectContaining({ afterWrite: true }))
    await act('refresh')
    expect(state.reason).toBe('exception')
    expect(state.decision?.id).toBe('g')
    expect(bdGateResolve).toHaveBeenCalledOnce()
  })

  it('preserves a create draft and reports uncertainty after an empty verification read', async () => {
    const { act, state, show } = setup()
    Object.assign(state, { adding: true, value: 'review' })
    show.mockResolvedValueOnce(null)
    await act('create')
    expect(show).toHaveBeenCalledWith('t', { preserveSelection: true })
    expect(state.error).toContain('gates.unknown')
    await act('refresh')
    expect(state.value).toBe('review')
    expect(state.adding).toBe(true)
    expect(bdGateCreate).toHaveBeenCalledOnce()
  })

  it.each(['list only', 'new Ready', 'verified'] as const)('reconciles dashboard Ready after Gate creation: %s', async scenario => {
    const { act, state, poll, show, dashboard, selected } = setup()
    const task: Issue = { ...selected.value!, type: 'task', status: 'open', gates: [] }
    const other = { ...task, id: 'other' }
    selected.value = task
    dashboard.updateFromPollData({ readyIssues: [task] })
    expect(dashboard.stats.value?.ready).toBe(1)
    Object.assign(state, { adding: true, value: 'review' })
    vi.mocked(bdGateCreate).mockResolvedValueOnce('g')
    const blocked = { ...task, gates: [{ id: 'g', kind: 'human', status: 'open', description: 'review' }] }
    show.mockResolvedValueOnce(blocked)
    poll.mockImplementationOnce(async options => {
      if (scenario === 'verified') return { openIssues: [blocked], closedIssues: [], readyIssues: [] }
      if (scenario === 'new Ready') dashboard.updateFromPollData({ readyIssues: [other] })
      options.onSuperseded?.()
      return null
    })
    await act('create')
    if (scenario === 'list only') {
      expect(dashboard.stats.value?.ready).toBeNull()
      expect(dashboard.error.value).toContain('gates.unknown')
      expect(state.value).toBe('review')
      dashboard.updateFromPollData({ readyIssues: [other] })
      expect(dashboard.readyIssues.value).toEqual([other])
      expect(dashboard.error.value).toBeNull()
    } else if (scenario === 'new Ready') {
      expect(dashboard.readyIssues.value).toEqual([other])
      expect(dashboard.error.value).toBeNull()
    } else {
      expect(dashboard.stats.value?.ready).toBe(0)
      expect(dashboard.error.value).toBeNull()
      expect(state.result).toContain('gates.created')
    }
  })

  it('does not invalidate Ready on a superseded read-only refresh', async () => {
    const { act, poll, ready, state } = setup()
    poll.mockImplementationOnce(async options => { options.onSuperseded?.(); return null })
    await act('refresh')
    expect(ready).not.toHaveBeenCalled()
    expect(state.error).toContain('gates.unknown')
  })

  it.each([
    ['✓ new: resolved - expired', 'closed', true],
    ['✓ new: resolved - expired', 'tombstone', false],
    ['summary only', 'closed', false],
  ] as const)('checks actual status by reported ID: %s / %s', async (details, status, verified) => {
    const { act, state, poll } = setup()
    vi.mocked(bdGateCheck).mockResolvedValueOnce(check).mockResolvedValueOnce({ ...check, details, summary: { ...check.summary, dry_run: false } })
    poll.mockResolvedValueOnce({ openIssues: [], readyIssues: [], closedIssues: [
      { type: 'gate', id: 'new', status } as Issue,
      { type: 'gate', id: 'g1', status: 'closed' } as Issue,
    ] })
    await act('preview')
    await act('apply')
    expect(state.result).not.toContain('g1')
    expect(state.result.includes('new')).toBe(verified)
    expect(state.error.includes('gates.unknown')).toBe(!verified)
  })
})
