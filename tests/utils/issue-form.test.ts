import { describe, expect, it } from 'vitest'
import { losesClaim } from '../../app/utils/issue-dates'
import { issueFormValues, changedIssueFields } from '../../app/utils/issue-form'

describe('issue edits', () => {
  it('requires claim confirmation only for an actual transition, keeping the draft intact', () => {
    const original = issueFormValues({ status: 'open' })
    const draft = { ...original, status: 'deferred', title: 'unsaved' }
    const changes = changedIssueFields(original, draft)
    expect(losesClaim('in_progress', changes.status)).toBe(true)
    expect(losesClaim('open', changes.status)).toBe(false)
    expect(losesClaim('in_progress', changedIssueFields(original, { ...draft, status: 'open' }).status)).toBe(false)
    expect(changedIssueFields(original, draft)).toEqual({ title: 'unsaved', status: 'deferred' })
  })

  it('only submits the new title even if the source changes during editing', () => {
    const source = { title: 'old', labels: ['a'], workingNotes: 'original' }
    const original = issueFormValues(source)
    const draft = { ...original, labels: [...original.labels], title: 'new' }
    source.labels.push('external')
    source.workingNotes = 'external'
    expect(changedIssueFields(original, draft)).toStrictEqual({ title: 'new' })
  })

  it.each(['decision', 'proposal', 'Unknown-Case', 'bug'])('preserves %s on a title-only edit', (type) => {
    const original = issueFormValues({ title: 'old', type })
    expect(original.type).toBe(type)
    const changes = changedIssueFields(original, { ...original, title: 'new' })
    expect(changes).toStrictEqual({ title: 'new' })
    expect(changedIssueFields(original, { ...original, type: 'another-type' })).toStrictEqual({ type: 'another-type' })
  })

  it.each(['review', 'acceptance'])('sends %s by name only when edited', (status) => {
    const original = issueFormValues({ title: 'old', status: 'open' })
    expect(changedIssueFields(original, { ...original, status })).toStrictEqual({ status })
    const saved = issueFormValues({ title: 'old', status })
    expect(saved.status).toBe(status)
    expect(changedIssueFields(saved, { ...saved, title: 'new' })).toStrictEqual({ title: 'new' })
  })

  it('distinguishes explicit clears from unchanged empty fields', () => {
    const empty = issueFormValues()
    const filled = { ...empty, labels: ['a'], parent: 'p', estimateMinutes: 45, workingNotes: 'one' }
    expect(changedIssueFields(filled, empty)).toStrictEqual({
      labels: [], parent: '', estimateMinutes: 0, workingNotes: '',
    })
    expect(changedIssueFields(empty, { ...empty, estimateMinutes: '' })).toStrictEqual({})
    expect(changedIssueFields(empty, { ...empty, estimateMinutes: 0 })).toStrictEqual({ estimateMinutes: 0 })
    expect(changedIssueFields(empty, { ...empty, workingNotes: 'one' })).toStrictEqual({ workingNotes: 'one' })
  })

  it('keeps defaults and the chosen parent for creation', () => {
    expect(issueFormValues(null, 'epic')).toMatchObject({ type: 'task', priority: 'p3', parent: 'epic' })
  })
})
