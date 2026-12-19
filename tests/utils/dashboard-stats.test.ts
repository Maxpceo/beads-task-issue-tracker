import { describe, it, expect } from 'vitest'
import type { Issue } from '~/types/issue'
import type { StatusMeta } from '~/composables/useStatuses'
import { computeStatsFromIssues } from '~/utils/issue-helpers'

function makeIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: 'test-1',
    title: 'Test',
    description: '',
    type: 'task',
    status: 'open',
    priority: 'p2',
    assignee: '',
    labels: [],
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
    comments: [],
    ...overrides,
  } as Issue
}

describe('computeStatsFromIssues', () => {
  it('ignores system rows in every KPI and chart while retaining project types', () => {
    const tasks = [makeIssue(), makeIssue({ type: 'proposal' })]
    const records = ['message', 'molecule', 'gate', 'event'].map(type => makeIssue({ type, priority: 'p0' }))
    expect(computeStatsFromIssues([...tasks, ...records])).toEqual(computeStatsFromIssues(tasks))
  })

  it('returns zeroed stats for empty array', () => {
    const stats = computeStatsFromIssues([])
    expect(stats.total).toBe(0)
    expect(stats.open).toBe(0)
    expect(stats.inProgress).toBe(0)
    expect(stats.blocked).toBe(0)
    expect(stats.closed).toBe(0)
    expect(stats.workflow).toBe(0)
    expect(stats.byType.bug).toBe(0)
    expect(stats.byPriority.p0).toBe(0)
  })

  it('counts total across all issues', () => {
    const issues = [
      makeIssue({ id: '1', status: 'open' }),
      makeIssue({ id: '2', status: 'closed' }),
      makeIssue({ id: '3', status: 'deferred' }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.total).toBe(3)
  })

  it('counts only true open issues as "open"', () => {
    const issues = [
      makeIssue({ id: '1', status: 'open' }),
      makeIssue({ id: '2', status: 'deferred' }),
      makeIssue({ id: '3', status: 'pinned' }),
      makeIssue({ id: '4', status: 'hooked' }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.open).toBe(1)
    expect(stats.inProgress).toBe(0)
  })

  it('counts in_progress separately', () => {
    const issues = [
      makeIssue({ id: '1', status: 'in_progress' }),
      makeIssue({ id: '2', status: 'in_progress' }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.inProgress).toBe(2)
  })

  it('counts blocked separately', () => {
    const issues = [makeIssue({ status: 'blocked' })]
    const stats = computeStatsFromIssues(issues)
    expect(stats.blocked).toBe(1)
  })

  it('counts open issues with blockers as blocked but still inside workflow', () => {
    const issues = [
      makeIssue({ id: '1', status: 'open', blockedBy: ['2'] }),
      makeIssue({ id: '2', status: 'open' }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.blocked).toBe(1)
    expect(stats.open).toBe(1)
    expect(stats.workflow).toBe(2)
  })

  it('counts workflow as everything except closed/deleted/tombstone (blocked included)', () => {
    const issues = [
      makeIssue({ id: '1', status: 'open' }),
      makeIssue({ id: '2', status: 'in_progress' }),
      makeIssue({ id: '3', status: 'deferred' }),
      makeIssue({ id: '4', status: 'blocked' }),
      makeIssue({ id: '5', status: 'closed' }),
      makeIssue({ id: '6', status: 'deleted' as any }),
      makeIssue({ id: '7', status: 'tombstone' as any }),
      makeIssue({ id: '8', status: 'open', blockedBy: ['1'] }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.workflow).toBe(5)
  })

  it('counts closed separately', () => {
    const issues = [makeIssue({ status: 'closed' })]
    const stats = computeStatsFromIssues(issues)
    expect(stats.closed).toBe(1)
  })

  it('counts by type', () => {
    const issues = [
      makeIssue({ id: '1', type: 'bug' }),
      makeIssue({ id: '2', type: 'bug' }),
      makeIssue({ id: '3', type: 'feature' }),
      makeIssue({ id: '4', type: 'epic' }),
      makeIssue({ id: '5', type: 'chore' }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.byType.bug).toBe(2)
    expect(stats.byType.feature).toBe(1)
    expect(stats.byType.task).toBe(0)
    expect(stats.byType.epic).toBe(1)
    expect(stats.byType.chore).toBe(1)
  })

  it('counts project and unlisted type names exactly, including object keys', () => {
    const issues = ['decision', 'proposal', 'proposal', 'Unknown-Case', '__proto__'].map(type => makeIssue({ type }))
    const { byType } = computeStatsFromIssues(issues)
    expect(byType.decision).toBe(1)
    expect(byType.proposal).toBe(2)
    expect(byType['Unknown-Case']).toBe(1)
    expect(byType['__proto__']).toBe(1)
    expect(byType.task).toBe(0)
  })

  it('counts by priority', () => {
    const issues = [
      makeIssue({ id: '1', priority: 'p0' }),
      makeIssue({ id: '2', priority: 'p0' }),
      makeIssue({ id: '3', priority: 'p4' }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.byPriority.p0).toBe(2)
    expect(stats.byPriority.p1).toBe(0)
    expect(stats.byPriority.p4).toBe(1)
  })

  it('includes closed issues in type and priority counts', () => {
    const issues = [
      makeIssue({ id: '1', status: 'closed', type: 'bug', priority: 'p0' }),
      makeIssue({ id: '2', status: 'open', type: 'bug', priority: 'p0' }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.byType.bug).toBe(2)
    expect(stats.byPriority.p0).toBe(2)
  })

  it('handles mixed realistic data', () => {
    const issues = [
      makeIssue({ id: '1', status: 'open', type: 'bug', priority: 'p0' }),
      makeIssue({ id: '2', status: 'in_progress', type: 'task', priority: 'p2' }),
      makeIssue({ id: '3', status: 'blocked', type: 'feature', priority: 'p1' }),
      makeIssue({ id: '4', status: 'closed', type: 'task', priority: 'p3' }),
      makeIssue({ id: '5', status: 'deferred', type: 'chore', priority: 'p4' }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.total).toBe(5)
    expect(stats.open).toBe(1)
    expect(stats.inProgress).toBe(1)
    expect(stats.blocked).toBe(1)
    expect(stats.closed).toBe(1)
    expect(stats.workflow).toBe(4)
  })

  it('initializes ready to 0', () => {
    const stats = computeStatsFromIssues([makeIssue()])
    expect(stats.ready).toBe(0)
  })
})

function makeStatus(overrides: Partial<StatusMeta> = {}): StatusMeta {
  return {
    name: 'on_hold',
    label: 'On Hold',
    category: 'frozen',
    isBuiltIn: false,
    ...overrides,
  }
}

describe('computeStatsFromIssues with statuses param', () => {
  it('counts custom frozen status as deferred', () => {
    const issues = [makeIssue({ id: '1', status: 'on_hold' })]
    const statuses = [makeStatus({ name: 'on_hold' })]
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.deferred).toBe(1)
  })

  it('excludes pinned from deferred even if category is frozen', () => {
    const issues = [makeIssue({ id: '1', status: 'pinned' })]
    const statuses = [makeStatus({ name: 'pinned', label: 'Pinned', isBuiltIn: true })]
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.deferred).toBe(0)
  })

  it('counts mix: deferred + custom frozen, excludes pinned', () => {
    const issues = [
      makeIssue({ id: '1', status: 'deferred' }),
      makeIssue({ id: '2', status: 'on_hold' }),
      makeIssue({ id: '3', status: 'pinned' }),
    ]
    const statuses = [
      makeStatus({ name: 'deferred', label: 'Deferred', isBuiltIn: true }),
      makeStatus({ name: 'on_hold' }),
      makeStatus({ name: 'pinned', label: 'Pinned', isBuiltIn: true }),
    ]
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.deferred).toBe(2)
  })

  it('silently drops stale status name (not in statuses map) — deferred stays 0', () => {
    const issues = [makeIssue({ id: '1', status: 'archived' })]
    const statuses: StatusMeta[] = []
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.deferred).toBe(0)
  })

  it('no statuses param: literal fallback still counts deferred correctly (regression)', () => {
    const issues = [
      makeIssue({ id: '1', status: 'deferred' }),
      makeIssue({ id: '2', status: 'open' }),
    ]
    const stats = computeStatsFromIssues(issues)
    expect(stats.deferred).toBe(1)
    expect(stats.open).toBe(1)
  })
})

describe('computeStatsFromIssues — category-mode with custom statuses', () => {
  it('custom triage (active) → попадает в open count', () => {
    const issues = [
      makeIssue({ id: '1', status: 'triage' }),
    ]
    const statuses = [
      makeStatus({ name: 'triage', label: 'Triage', category: 'active' }),
    ]
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.open).toBe(1)
    expect(stats.inProgress).toBe(0)
    expect(stats.closed).toBe(0)
  })

  it('custom archived (done) → попадает в closed count', () => {
    const issues = [
      makeIssue({ id: '1', status: 'archived' }),
    ]
    const statuses = [
      makeStatus({ name: 'archived', label: 'Archived', category: 'done' }),
    ]
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.closed).toBe(1)
    expect(stats.open).toBe(0)
  })

  it('custom peer_review (wip, не review-chain) → попадает в inProgress count', () => {
    const issues = [
      makeIssue({ id: '1', status: 'peer_review' }),
    ]
    const statuses = [
      makeStatus({ name: 'peer_review', label: 'Peer Review', category: 'wip' }),
    ]
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.inProgress).toBe(1)
    expect(stats.inReview).toBe(0)
  })

  it('СТРАЖ: in_progress + blockedBy → blocked, не inProgress', () => {
    const issues = [
      makeIssue({ id: '1', status: 'in_progress', blockedBy: ['2'] }),
      makeIssue({ id: '2', status: 'open' }),
    ]
    const statuses = [
      makeStatus({ name: 'in_progress', label: 'In Progress', category: 'wip' }),
      makeStatus({ name: 'open', label: 'Open', category: 'active' }),
    ]
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.blocked).toBe(1)
    expect(stats.inProgress).toBe(0)
  })

  it('СТРАЖ: in_progress + malformed blockedBy не считается blocked KPI', () => {
    const issues = [
      makeIssue({
        id: '1',
        status: 'in_progress',
        blockedBy: ['discovered-from:beads-task-issue-tracker-garn'],
      }),
    ]
    const statuses = [
      makeStatus({ name: 'in_progress', label: 'In Progress', category: 'wip' }),
    ]
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.blocked).toBe(0)
    expect(stats.inProgress).toBe(1)
  })

  it('СТРАЖ: inreview + blockedBy → blocked, не inReview', () => {
    const issues = [
      makeIssue({ id: '1', status: 'inreview', blockedBy: ['2'] }),
      makeIssue({ id: '2', status: 'open' }),
    ]
    const statuses = [
      makeStatus({ name: 'inreview', label: 'In Review', category: 'wip' }),
      makeStatus({ name: 'open', label: 'Open', category: 'active' }),
    ]
    const stats = computeStatsFromIssues(issues, statuses)
    expect(stats.blocked).toBe(1)
    expect(stats.inReview).toBe(0)
  })

  it('legacy-mode без statuses: closed/open/in_progress/deferred работают через literal switch', () => {
    const issues = [
      makeIssue({ id: '1', status: 'open' }),
      makeIssue({ id: '2', status: 'in_progress' }),
      makeIssue({ id: '3', status: 'closed' }),
      makeIssue({ id: '4', status: 'deferred' }),
    ]
    // Без statuses — legacy mode
    const stats = computeStatsFromIssues(issues)
    expect(stats.open).toBe(1)
    expect(stats.inProgress).toBe(1)
    expect(stats.closed).toBe(1)
    expect(stats.deferred).toBe(1)
  })
})
