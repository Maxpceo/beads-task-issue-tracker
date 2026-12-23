import { describe, expect, it } from 'vitest'
import type { Issue } from '~/types/issue'
import { confirmsDate, dateWarnings, localInput, offsetTimestamp, overdueSelection } from '~/utils/issue-dates'

const at = '2026-03-04T00:15:00+05:00'
const issue = { id: 'a', status: 'in_progress', dueAt: at, deferUntil: null } as Issue

describe('issue dates', () => {
  it('round-trips the local minute with its offset across a UTC day boundary', () => {
    const timestamp = offsetTimestamp(localInput(new Date(at)))!
    expect(timestamp).toMatch(/[+-]\d\d:\d\d$/)
    expect(new Date(timestamp).toISOString()).toBe('2026-03-03T19:15:00.000Z')
    expect(offsetTimestamp('2026-02-30T00:00')).toBeNull()
    expect(offsetTimestamp('2026-02-10')).toBeNull()
  })

  it('counts strictly past deadlines including deferred, excluding closed and marking unknown', () => {
    const rows = [issue, { ...issue, status: 'deferred', id: 'b' }, { ...issue, id: 'c', status: 'closed' },
      { ...issue, id: 'd', dueAt: null }, { ...issue, id: 'e', dueAt: 'bad' }]
    expect(overdueSelection(rows, Date.parse(at)).ids.size).toBe(0)
    expect(overdueSelection(rows, Date.parse(at) + 1)).toEqual({ ids: new Set(['a', 'b']), partial: true })
    expect(overdueSelection(rows.slice(0, 4), Date.parse(at) + 1).partial).toBe(false)
  })

  it('warns on either edit at equality and about ending in_progress even without a date', () => {
    expect(dateWarnings(issue, { kind: 'defer', at })).toEqual({ conflict: true, claim: true })
    expect(dateWarnings(issue, { kind: 'indefinite' })).toEqual({ conflict: false, claim: true })
    expect(dateWarnings({ ...issue, deferUntil: at }, { kind: 'due', at }).conflict).toBe(true)
  })

  it('requires explicit removal and preservation of the independent field', () => {
    const deferred = { ...issue, status: 'deferred', deferUntil: at }
    expect(confirmsDate(deferred, { kind: 'indefinite' }, { ...deferred, deferUntil: null })).toBe(true)
    expect(confirmsDate(deferred, { kind: 'indefinite' }, { ...deferred, deferUntil: undefined })).toBe(false)
    expect(confirmsDate(deferred, { kind: 'clearDue' }, { ...deferred, dueAt: null, deferUntil: null })).toBe(false)
    expect(confirmsDate(deferred, { kind: 'undefer' }, { ...issue, status: 'open' })).toBe(true)
  })
})
