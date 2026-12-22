import { describe, expect, it } from 'vitest'
import { assignmentHistory, historyChanges, historyFeed } from '~/utils/issue-history'

const created_at = '2026-12-21T06:08:39Z'
const event = { event_type: 'updated', actor: 'Maria', created_at }
const version = (assignee?: string, CommitDate = created_at) => ({ Issue: { id: 'a-1', assignee }, CommitDate })

describe('historyChanges', () => {
  it('only compares patch keys, preserving missing, cleared and falsy values', () => {
    const old_value = JSON.stringify({ title: 'keep', priority: 1, notes: 'old', metadata: { a: 2, b: 3 } })
    const new_value = JSON.stringify({ priority: 0, notes: null, pinned: false, metadata: { b: 3, a: 2 } })
    expect(historyChanges({ ...event, old_value, new_value })).toEqual([
      { field: 'priority', before: 1, after: 0 }, { field: 'notes', before: 'old', after: null },
      { field: 'pinned', before: undefined, after: false },
    ])
  })

  it('does not present a missing patch as removal of a snapshot', () => {
    const incomplete = { ...event, old_value: '{"title":"kept"}' }
    expect(historyChanges(incomplete)).toEqual([])
    expect(historyFeed([incomplete], []).partial).toBe(true)
  })

  it('keeps non-object strings literal and distinguishes an empty string from missing data', () => {
    expect(historyChanges({ ...event, old_value: '{old', new_value: 'false' }))
      .toEqual([{ field: '', before: '{old', after: 'false' }])
    expect(historyChanges({ ...event, old_value: 'old', new_value: '' })[0]?.after).toBe('')
    expect(historyChanges({ ...event, old_value: 'old' })[0]?.after).toBeUndefined()
  })
})

describe('historyFeed', () => {
  it('keeps ties in source order without attributing changes to Committer', () => {
    const uncredited = { ...event, actor: undefined, Committer: 'root', created_at: 'bad' }
    const feed = historyFeed([uncredited, event, { ...event, actor: 'Alice' }, null,
      { ...event, actor: 'last', created_at: '2026-12-21T09:08:40+03:00' }], [])
    expect(feed.entries.map(e => e.actor)).toEqual(['last', 'Maria', 'Alice', undefined])
    expect(feed.entries.at(-1)?.time).toBeNull()
    expect(feed.partial).toBe(true)
    expect(historyFeed([], [])).toEqual({ entries: [], partial: false })
  })

  it('flags a malformed patch following a snapshot, but preserves ordinary string changes', () => {
    const broken = historyFeed([{ ...event, old_value: '{"priority":1}', new_value: '{"priority":' }], [])
    expect(broken.partial).toBe(true)
    expect(broken.entries[0]?.changes).toEqual([])
    const plain = historyFeed([{ ...event, old_value: 'open', new_value: 'closed' }], [])
    expect(plain.partial).toBe(false)
    expect(plain.entries[0]?.changes).toEqual([{ field: '', before: 'open', after: 'closed' }])
  })

  it('does not render a comment ID payload as text when its comment is missing', () => {
    const reference = { ...event, event_type: 'comment_added', new_value: '{"comment_id":1}' }
    const unresolved = historyFeed([reference], [])
    expect(unresolved.entries[0]?.note).toBeUndefined()
    expect(unresolved.partial).toBe(true)
    const plain = historyFeed([{ ...reference, new_value: 'actual text' }], [])
    expect(plain.entries[0]?.note).toBe('actual text')
    expect(plain.partial).toBe(false)
  })

  it('supplements comments by confirmed comment ID, never by event ID or shared text', () => {
    const comment = { id: '1', author: 'Maria', text: 'again', created_at }
    const commented = { ...event, event_type: 'comment_added', id: '2', new_value: '{"comment_id":1}' }
    const feed = historyFeed([commented, commented], [comment, { ...comment, id: '2' }])
    expect(feed.entries.map(entry => entry.note)).toEqual(['again', 'again'])
    expect(feed.partial).toBe(false)
  })
})

describe('assignmentHistory', () => {
  it('uses version order, not equal timestamps, note edits or short labels', () => {
    const b = '019b65ec-1234-4321-8123-0123456744c9'
    const a = b.replace('1234', '9999')
    const snapshots = [version(b), version(a), version(b), version(b), version()]
    const result = assignmentHistory(snapshots)
    expect(result.periods.map(p => p.name)).toEqual([b, a, b])
    expect(result.unique).toBe(2)
    expect(result.partial).toBe(false)
  })

  it('ends a period on unassignment and never bridges missing versions', () => {
    const result = assignmentHistory([version('B'), version(' '), version('B'), null, version('B')])
    expect(result.periods.map(p => p.end)).toEqual([undefined, Date.parse(created_at), null])
    expect(result.periods[1]?.start).toBeNull()
    expect(result.partial).toBe(true)
    expect(assignmentHistory([version('A', 'bad')]).partial).toBe(true)
    expect(assignmentHistory([]).periods).toEqual([])
  })
})
