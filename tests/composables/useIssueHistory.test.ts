import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useIssueHistory } from '~/composables/useIssueHistory'
import type { HistoryRows, Issue } from '~/types/issue'
import { bdHistory } from '~/utils/bd-api'
import { makeDeferred } from '../helpers/deferred'

vi.mock('~/utils/bd-api', () => ({ bdHistory: vi.fn() }))

function setup() {
  const path = ref('/project')
  const selected = ref<Issue | null>({ id: 'a-1' } as Issue)
  return { path, selected, ...useIssueHistory(path, selected) }
}

const read = vi.mocked(bdHistory)
const version = { CommitDate: '2026-12-23T00:00:00Z', Issue: { id: 'a-1', assignee: 'B' } }

describe('useIssueHistory', () => {
  beforeEach(() => { read.mockReset().mockResolvedValue([]) })

  it('does not read on selection or polling; rereads only requested sources on reopening', async () => {
    const { state, open, selected } = setup()
    selected.value = { id: 'a-2' } as Issue
    expect(read).not.toHaveBeenCalled()
    await open('assignments')
    expect(read).toHaveBeenCalledWith('a-2', '/project', 'versions')
    selected.value = { id: 'a-2', assignee: 'fresh' } as Issue
    expect(state.tab).toBe('assignments')
    expect(read).toHaveBeenCalledTimes(1)
    await open('card')
    await open('assignments')
    expect(read).toHaveBeenCalledTimes(2)
    expect(state.assignments?.periods).toEqual([])
  })

  it.each(['issue', 'project', 'tab'])('discards late A → B → A responses by %s generation', async (kind) => {
    const { path, selected, state, open } = setup()
    const pending = makeDeferred<HistoryRows<'versions'>>()
    read.mockReturnValueOnce(pending.promise)
    const old = open('assignments')
    if (kind === 'issue') {
      selected.value = { id: 'a-2' } as Issue
      selected.value = { id: 'a-1' } as Issue
    } else if (kind === 'project') {
      path.value = '/other'
      path.value = '/project'
    } else await open('card')
    expect(state.tab).toBe('card')
    expect(state.loading).toBe(false)
    await open('assignments')
    pending.resolve([version])
    await old
    expect(state.assignments?.periods).toEqual([])
  })

  it('distinguishes confirmed empty comments from a missing known comment, even after a late detail read', async () => {
    const { state, open, selected } = setup()
    selected.value = { ...selected.value!, comments: [], commentCount: 0 }
    await open('history')
    expect(state.feed).toEqual({ entries: [], partial: false })
    selected.value.comments.push({ id: 'c', content: 'known', author: 'A', createdAt: version.CommitDate })
    expect(state.feed?.partial).toBe(true)
    await open('history')
    expect(state.feed?.partial).toBe(true)
  })

  it('marks a short comments response partial without discarding the returned comment', async () => {
    const { state, open, selected } = setup()
    selected.value = { id: 'a-1', commentCount: 2 } as Issue
    read.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([
      { id: '1', author: 'A', created_at: version.CommitDate, text: 'only one' },
    ])
    await open('history')
    expect(state.feed?.partial).toBe(true)
    expect(state.feed?.entries[0]?.note).toBe('only one')
  })

  it('reports source errors while preserving other results and clears them on retry', async () => {
    const { state, open } = setup()
    read.mockResolvedValueOnce([version]).mockRejectedValueOnce('denied').mockResolvedValueOnce([
      { id: 'c', text: 'message', created_at: version.CommitDate, author: 'A' },
    ])
    await open('history')
    expect(state.errors).toEqual([{ source: 'events', message: 'denied' }])
    expect(state.feed?.entries[0]?.note).toBe('message')
    expect(state.assignments?.unique).toBe(1)
    read.mockRejectedValue('failed')
    await open('history')
    expect(state.errors).toHaveLength(3)
    expect(state.feed).toBeNull()
    expect(state.assignments).toBeNull()
    read.mockResolvedValue([])
    await open('history')
    expect(state.errors).toEqual([])
    expect(state.feed?.entries).toEqual([])
  })
})
