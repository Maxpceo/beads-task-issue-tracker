import { describe, expect, it } from 'vitest'
import { issueFormValues, changedIssueFields } from '../../app/utils/issue-form'

describe('issue edits', () => {
  it('only submits the new title even if the source changes during editing', () => {
    const source = { title: 'old', labels: ['a'], workingNotes: 'original' }
    const original = issueFormValues(source)
    const draft = { ...original, labels: [...original.labels], title: 'new' }
    source.labels.push('external')
    source.workingNotes = 'external'
    expect(changedIssueFields(original, draft)).toStrictEqual({ title: 'new' })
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
