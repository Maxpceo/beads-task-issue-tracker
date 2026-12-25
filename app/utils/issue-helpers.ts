/**
 * Pure helper functions for issue data manipulation.
 * Extracted from useIssues composable for testability.
 */
import { isSystemIssueType, LEGACY_ISSUE_TYPES } from '~/types/issue'
import type { Issue, DashboardStats, IssuePriority, IssueStatus, ChildIssue } from '~/types/issue'
import type { StatusMeta } from '~/composables/useStatuses'
import type { IssueGroup } from '~/composables/useIssues'
import {
  REVIEW_CHAIN_STATUSES,
  REVIEW_SET,
  computeActiveStatuses,
  computeInProgressKpiStatuses,
  computeFrozenKpiStatuses,
  computeDoneStatuses,
  computeWorkflowStatuses,
} from '~/utils/workflow-statuses'

/**
 * Deduplicate issues by ID, keeping the most recently updated version.
 */
export function deduplicateIssues(issues: Issue[]): Issue[] {
  const issueMap = new Map<string, Issue>()

  for (const issue of issues) {
    const existing = issueMap.get(issue.id)

    if (!existing) {
      issueMap.set(issue.id, issue)
    } else {
      const existingDate = new Date(existing.updatedAt).getTime()
      const currentDate = new Date(issue.updatedAt).getTime()

      if (currentDate > existingDate) {
        issueMap.set(issue.id, issue)
      }
    }
  }

  return Array.from(issueMap.values())
}

/**
 * Populate `parent` (derived from explicit link or dot-notation ID) and
 * aggregate `children` lists on epics, using only the data in the given array.
 *
 * Mutates issues in place. Used by fetchIssues / fetchPollData / warmUpFromCache
 * to rebuild hierarchy without issuing extra `bd show` calls.
 */
export function linkParentsAndChildren(issues: Issue[]): void {
  const issueMap = new Map(issues.map(i => [i.id, i]))

  // Fill in parent details (derive from ID pattern if not explicitly set).
  for (const issue of issues) {
    const parentId = getParentIdFromIssue(issue)
    if (!parentId) continue
    const parentIssue = issueMap.get(parentId)
    if (!parentIssue) continue
    issue.parent = {
      id: parentIssue.id,
      title: parentIssue.title,
      status: parentIssue.status,
      priority: parentIssue.priority,
    }
  }

  // Aggregate children per epic.
  const childrenByParent = new Map<string, ChildIssue[]>()
  for (const issue of issues) {
    if (!issue.parent?.id) continue
    let list = childrenByParent.get(issue.parent.id)
    if (!list) {
      list = []
      childrenByParent.set(issue.parent.id, list)
    }
    list.push({ id: issue.id, title: issue.title, status: issue.status, priority: issue.priority })
  }
  for (const [epicId, children] of childrenByParent) {
    const epic = issueMap.get(epicId)
    if (epic) epic.children = children
  }
}

/**
 * True when `id` is a non-empty bead id without relationship-type prefixes.
 * Rejects empty strings and values containing `:` (e.g. `discovered-from:…`).
 */
function isWellFormedIssueId(id: string): boolean {
  return id.length > 0 && !id.includes(':')
}

/**
 * Remove closed and malformed issue IDs from dependency references.
 *
 * `bd list/show` can return stale `blockedBy`/`blocks` links after a blocker is
 * closed, and occasionally malformed ids (empty or relationship-prefixed like
 * `discovered-from:…`). Malformed ids are always dropped; closed ids present in
 * the current list are dropped; well-formed unknown ids are kept (they may be
 * live blockers outside the current fetch window).
 */
export function pruneClosedBlockers(issues: Issue[]): void {
  const closedIds = new Set(
    issues
      .filter(issue => issue.status === 'closed')
      .map(issue => issue.id),
  )

  for (const issue of issues) {
    if (issue.blockedBy?.length) {
      const activeBlockers = issue.blockedBy.filter(
        id => isWellFormedIssueId(id) && !closedIds.has(id),
      )
      issue.blockedBy = activeBlockers.length ? activeBlockers : undefined
    }

    if (issue.blocks?.length) {
      const activeBlockedIssues = issue.blocks.filter(
        id => isWellFormedIssueId(id) && !closedIds.has(id),
      )
      issue.blocks = activeBlockedIssues.length ? activeBlockedIssues : undefined
    }
  }
}

/**
 * Determine whether an issue should appear in blocked views.
 *
 * BLOCKED when status is explicitly `blocked`, or when status is not closed and
 * `blockedBy` contains at least one well-formed id. Malformed entries
 * (empty / containing `:`) do not count as live blockers.
 */
export function isIssueBlocked(issue: Pick<Issue, 'status' | 'blockedBy'>): boolean {
  if (issue.status === 'blocked') return true
  if (issue.status === 'closed') return false
  return !!issue.blockedBy?.some(isWellFormedIssueId)
}

/**
 * Determine whether an issue belongs in the WORKFLOW view.
 *
 * WORKFLOW includes everything except closed/deleted/tombstone — blocked
 * issues are part of the workflow (they remain in the work pipeline, just
 * currently waiting to be unblocked). Matches `computeWorkflowStatuses`
 * (categories active/wip/frozen), where `blocked` sits in `wip`.
 */
export function isIssueWorkflow(issue: Pick<Issue, 'status' | 'blockedBy'>): boolean {
  const status = issue.status as string
  return status !== 'closed' && status !== 'deleted' && status !== 'tombstone'
}

/**
 * Natural sort comparison for IDs (handles multi-digit numbers correctly).
 * e.g., "40b.2" < "40b.10" instead of "40b.10" < "40b.2"
 */
export function naturalCompare(a: string, b: string): number {
  const aParts = a.split(/(\d+)/)
  const bParts = b.split(/(\d+)/)

  for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
    const aPart = aParts[i] || ''
    const bPart = bParts[i] || ''

    const aNum = parseInt(aPart, 10)
    const bNum = parseInt(bPart, 10)

    if (!isNaN(aNum) && !isNaN(bNum)) {
      if (aNum !== bNum) return aNum - bNum
    } else {
      if (aPart < bPart) return -1
      if (aPart > bPart) return 1
    }
  }
  return 0
}

/**
 * Get parent ID from an issue — uses explicit parent.id if available,
 * falls back to dot notation pattern (e.g., "abc.1" → "abc").
 */
export function getParentIdFromIssue(issue: Issue): string | null {
  if (issue.parent?.id) {
    return issue.parent.id
  }

  const lastDotIndex = issue.id.lastIndexOf('.')
  if (lastDotIndex === -1) return null

  const suffix = issue.id.slice(lastDotIndex + 1)
  if (/^\d+$/.test(suffix)) {
    return issue.id.slice(0, lastDotIndex)
  }
  return null
}

/**
 * Compare child issues by ID suffix (ascending), falling back to createdAt.
 */
export function compareChildIssues(a: Issue, b: Issue): number {
  const getSuffix = (id: string): number | null => {
    const lastDotIndex = id.lastIndexOf('.')
    if (lastDotIndex === -1) return null
    const suffix = id.slice(lastDotIndex + 1)
    return /^\d+$/.test(suffix) ? parseInt(suffix, 10) : null
  }

  const suffixA = getSuffix(a.id)
  const suffixB = getSuffix(b.id)

  if (suffixA !== null && suffixB !== null) return suffixA - suffixB
  if (suffixA !== null) return -1
  if (suffixB !== null) return 1

  return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
}

/** Category rank for floating active tasks to top (wip first, done last) */
export const categoryRank: Record<string, number> = {
  wip: 0,
  active: 1,
  frozen: 2,
  done: 3,
}

/** Sort orders for status, priority, and type fields */
export const statusOrder: Record<string, number> = {
  in_progress: 0,
  open: 1,
  blocked: 2,
  closed: 3,
}

export const priorityOrder: Record<string, number> = {
  p0: 0,
  p1: 1,
  p2: 2,
  p3: 3,
  p4: 4,
}

export const typeOrder: Record<string, number> = {
  bug: 0,
  feature: 1,
  task: 2,
  epic: 3,
  chore: 4,
}

/**
 * Sort issues by a given field and direction.
 * Pinned issues always float to the top regardless of sort field/direction.
 * Within pinned and non-pinned partitions, the requested sort applies normally.
 * Returns a new sorted array (does not mutate input).
 */
export function sortIssues(
  issues: Issue[],
  field: string | null,
  direction: 'asc' | 'desc',
  pinnedIds?: string[],
  options?: { floatActive?: boolean; resolveCategory?: (status: string) => string | undefined }
): Issue[] {
  const pinnedSet = new Set(pinnedIds || [])
  const resolveCategory = options?.floatActive ? options.resolveCategory : undefined
  const rankOf = (issue: Issue): number =>
    categoryRank[resolveCategory!(issue.status) ?? 'active'] ?? 1

  // No sort field: just float pinned to top (and optionally by category), keep original order otherwise
  if (!field) {
    if (pinnedSet.size === 0 && !resolveCategory) return issues
    const pinned = issues.filter(i => pinnedSet.has(i.id))
    const rest = issues.filter(i => !pinnedSet.has(i.id))
    if (resolveCategory) {
      pinned.sort((a, b) => rankOf(a) - rankOf(b))
      rest.sort((a, b) => rankOf(a) - rankOf(b))
    }
    return [...pinned, ...rest]
  }
  const sorted = [...issues]
  const dir = direction === 'asc' ? 1 : -1

  sorted.sort((a, b) => {
    // Tier 1: pinned issues always on top
    const aPinned = pinnedSet.has(a.id) ? 0 : 1
    const bPinned = pinnedSet.has(b.id) ? 0 : 1
    if (aPinned !== bPinned) return aPinned - bPinned

    // Tier 2: category rank (when floatActive enabled)
    if (resolveCategory) {
      const catDelta = rankOf(a) - rankOf(b)
      if (catDelta !== 0) return catDelta
    }

    // Tier 3: sort by requested field within each partition
    let aVal: string | number | null = null
    let bVal: string | number | null = null

    switch (field) {
      case 'id':
        return naturalCompare(a.id.toLowerCase(), b.id.toLowerCase()) * dir
      case 'status':
        aVal = statusOrder[a.status] ?? 99
        bVal = statusOrder[b.status] ?? 99
        break
      case 'priority':
        aVal = priorityOrder[a.priority] ?? 99
        bVal = priorityOrder[b.priority] ?? 99
        break
      case 'type':
        aVal = typeOrder[a.type] ?? 99
        bVal = typeOrder[b.type] ?? 99
        break
      case 'pinned':
        // Already partitioned above — sort by updatedAt within each group
        aVal = a.updatedAt ? new Date(a.updatedAt).getTime() : 0
        bVal = b.updatedAt ? new Date(b.updatedAt).getTime() : 0
        break
      case 'labels':
        aVal = a.labels?.length ? a.labels[0]!.toLowerCase() : '\uffff'
        bVal = b.labels?.length ? b.labels[0]!.toLowerCase() : '\uffff'
        break
      case 'createdAt':
      case 'updatedAt':
        aVal = a[field] ? new Date(a[field]).getTime() : 0
        bVal = b[field] ? new Date(b[field]).getTime() : 0
        break
      default:
        aVal = String(a[field as keyof Issue] ?? '').toLowerCase()
        bVal = String(b[field as keyof Issue] ?? '').toLowerCase()
    }

    if (aVal < bVal) return -1 * dir
    if (aVal > bVal) return 1 * dir
    return naturalCompare(a.id.toLowerCase(), b.id.toLowerCase())
  })

  return sorted
}

/**
 * Check if an issue matches a search term across 8 fields.
 * @param issue - The issue to check.
 * @param term - Already lowercased and trimmed search term. Empty string → false.
 */
export function matchesSearch(issue: Issue, term: string): boolean {
  if (!term) return false
  return (
    issue.id.toLowerCase().includes(term) ||
    issue.title.toLowerCase().includes(term) ||
    (issue.description?.toLowerCase().includes(term) ?? false) ||
    (issue.labels?.some(l => l.toLowerCase().includes(term)) ?? false) ||
    (issue.workingNotes?.toLowerCase().includes(term) ?? false) ||
    (issue.acceptanceCriteria?.toLowerCase().includes(term) ?? false) ||
    (issue.designNotes?.toLowerCase().includes(term) ?? false) ||
    (issue.comments?.some(c => c.content?.toLowerCase().includes(term)) ?? false)
  )
}

/**
 * Build a map of epic id → direct children from a list of issues.
 * Used for leaf-up filtering: an epic passes status/search filters if itself
 * matches OR at least one direct child matches.
 */
function buildChildrenByEpic(issues: Issue[]): Map<string, Issue[]> {
  const map = new Map<string, Issue[]>()
  const epicIds = new Set(issues.filter(i => i.type === 'epic').map(i => i.id))
  for (const issue of issues) {
    if (issue.type === 'epic') continue
    const parentId = getParentIdFromIssue(issue)
    if (parentId && epicIds.has(parentId)) {
      let arr = map.get(parentId)
      if (!arr) { arr = []; map.set(parentId, arr) }
      arr.push(issue)
    }
  }
  return map
}

/**
 * Apply a predicate with leaf-up semantics: an issue passes if it matches the
 * predicate, or if it is an epic with at least one direct child that matches.
 */
function passesLeafUp(
  issue: Issue,
  predicate: (i: Issue) => boolean,
  childrenByEpic: Map<string, Issue[]>,
): boolean {
  if (predicate(issue)) return true
  if (issue.type === 'epic') {
    return (childrenByEpic.get(issue.id) || []).some(predicate)
  }
  return false
}

type Exclusions = Record<'status' | 'priority' | 'type' | 'labels' | 'assignee', string[]>

/**
 * Filter issues based on inclusion filters, exclusion filters, and search.
 */
export function filterIssues(
  issues: Issue[],
  filters: { status: string[]; type: string[]; priority: string[]; assignee: string[]; search: string; labels: string[] },
  exclusions: Exclusions,
  workflowStatuses?: IssueStatus[],
  readyIssues?: Issue[],
): Issue[] {
  // Global-search semantics (Jira/Linear): active search bypasses all
  // filters/exclusions so the user can locate issues hidden by the current view.
  const searchTerm = filters.search?.trim()
  if (searchTerm) {
    const search = searchTerm.toLowerCase()
    const matches = (i: Issue) => matchesSearch(i, search)
    const childrenByEpic = buildChildrenByEpic(issues)
    return issues.filter(issue => passesLeafUp(issue, matches, childrenByEpic))
  }

  let result = issues

  // Status filter (default: WORKFLOW view)
  if (readyIssues) {
    // bd ready is authoritative even when list still contains a resolved blocker.
    result = readyIssues
  } else if (filters.status.length > 0) {
    const includeBlocked = filters.status.includes('blocked')
    const passesStatus = (issue: Issue): boolean => {
      if (includeBlocked && isIssueBlocked(issue)) return true
      if (!includeBlocked && isIssueBlocked(issue)) return false
      return filters.status.includes(issue.status)
    }
    const childrenByEpic = buildChildrenByEpic(result)
    result = result.filter(issue => passesLeafUp(issue, passesStatus, childrenByEpic))
  } else {
    result = result.filter(issue => workflowStatuses ? workflowStatuses.includes(issue.status) : isIssueWorkflow(issue))
  }

  if (filters.type.length > 0) {
    result = result.filter((issue) => filters.type.includes(issue.type))
  }

  if (filters.priority.length > 0) {
    result = result.filter((issue) => filters.priority.includes(issue.priority))
  }

  if (filters.assignee.length > 0) {
    result = result.filter((issue) => issue.assignee && filters.assignee.includes(issue.assignee))
  }

  // Labels: OR logic (issue must have AT LEAST ONE selected label)
  if (filters.labels.length > 0) {
    result = result.filter((issue) =>
      filters.labels.some(filterLabel =>
        issue.labels?.some(l => l.toLowerCase() === filterLabel.toLowerCase()),
      ),
    )
  }

  return applyExclusions(result, exclusions)
}

/** Persistent project exclusions apply to both the list and dashboard, unlike search and inclusion filters. */
export function applyExclusions(issues: Issue[], exclusions: Exclusions): Issue[] {
  let result = issues
  if (exclusions.status.length > 0) {
    const excludeBlocked = exclusions.status.includes('blocked')
    result = result.filter((issue) => {
      if (excludeBlocked && isIssueBlocked(issue)) return false
      return !exclusions.status.includes(issue.status)
    })
  }
  if (exclusions.priority.length > 0) {
    result = result.filter(issue => !exclusions.priority.includes(issue.priority))
  }
  if (exclusions.type.length > 0) {
    result = result.filter(issue => !exclusions.type.includes(issue.type))
  }
  if (exclusions.labels.length > 0) {
    result = result.filter(issue =>
      !issue.labels?.some(l => exclusions.labels.includes(l.toLowerCase())),
    )
  }
  if (exclusions.assignee.length > 0) {
    result = result.filter(issue =>
      !exclusions.assignee.includes(issue.assignee || ''),
    )
  }

  return result
}

/**
 * Group issues into epic/children hierarchy.
 * Optional previewIds limit active child previews before pagination, not progress totals.
 *
 * By default, epic grouping is preserved even when the epic itself is filtered out
 * (e.g. clicking a KPI card narrows statuses), as long as at least one child
 * of the epic is visible in paginatedIssues. The orphaned epic wrapper is
 * inserted at the position of its first visible child in the sort order.
 *
 * Known limitation — direct parent only: only the immediate parent epic is
 * restored. If there is a two-level hierarchy (epic-A → epic-B → task) and
 * only the task passes the filter, epic-B wrapper appears but epic-A remains
 * hidden. Multi-level restoration is out of scope.
 *
 * Known limitation — pagination: if the epic is absent from paginatedIssues
 * AND all its children are beyond the current page window, no wrapper appears.
 * This matches the existing paginatedIssues = slice(0, page*size) contract.
 */
export function groupIssues(
  paginatedIssues: Issue[],
  allIssues: Issue[],
  restoreFilteredEpics = true,
  previewIds?: ReadonlySet<string>,
): IssueGroup[] {
  const groups: IssueGroup[] = []
  const processedIds = new Set<string>()

  // Pass 1: Identify epic IDs + build epicById map for orphan restoration
  const allEpicIds = new Set<string>()
  const epicById = new Map<string, Issue>()
  for (const issue of allIssues) {
    if (issue.type === 'epic') {
      allEpicIds.add(issue.id)
      epicById.set(issue.id, issue)
    }
  }

  // Single pass over paginatedIssues: build paginatedEpicIds (epic directly visible)
  // and visibleEpicIds = paginatedEpicIds ∪ {parents of visible children}.
  const paginatedEpicIds = new Set<string>()
  const visibleEpicIds = new Set<string>()
  for (const issue of paginatedIssues) {
    if (issue.type === 'epic') {
      paginatedEpicIds.add(issue.id)
      visibleEpicIds.add(issue.id)
    } else {
      const parentId = getParentIdFromIssue(issue)
      if (restoreFilteredEpics && parentId && allEpicIds.has(parentId)) visibleEpicIds.add(parentId)
    }
  }

  // Pass 2: Build children maps
  const allEpicChildrenMap = new Map<string, Issue[]>()
  for (const issue of allIssues) {
    const parentId = getParentIdFromIssue(issue)
    if (parentId && allEpicIds.has(parentId)) {
      let children = allEpicChildrenMap.get(parentId)
      if (!children) { children = []; allEpicChildrenMap.set(parentId, children) }
      children.push(issue)
    }
  }

  const filteredEpicChildrenMap = new Map<string, Issue[]>()
  for (const issue of paginatedIssues) {
    const parentId = getParentIdFromIssue(issue)
    if (parentId && visibleEpicIds.has(parentId)) {
      let children = filteredEpicChildrenMap.get(parentId)
      if (!children) { children = []; filteredEpicChildrenMap.set(parentId, children) }
      children.push(issue)
    }
  }

  const buildEpicGroup = (epic: Issue): IssueGroup => {
    const filteredChildren = (filteredEpicChildrenMap.get(epic.id) || []).sort(compareChildIssues)
    const allChildren = (allEpicChildrenMap.get(epic.id) || []).sort(compareChildIssues)
    const inProgressChild = allChildren.find(c => c.status === 'in_progress' && (!previewIds || previewIds.has(c.id)))
    return {
      epic,
      children: filteredChildren,
      childCount: allChildren.length,
      closedChildCount: allChildren.filter(c => c.status === 'closed').length,
      inProgressChild: inProgressChild ? {
        id: inProgressChild.id, title: inProgressChild.title, priority: inProgressChild.priority,
        gates: inProgressChild.gates, gatesStale: inProgressChild.gatesStale,
        status: inProgressChild.status, dueAt: inProgressChild.dueAt, deferUntil: inProgressChild.deferUntil,
      } : undefined,
    }
  }

  // Single pass: create groups in sort order (epics stay where the sort places them)
  for (const issue of paginatedIssues) {
    if (processedIds.has(issue.id)) continue

    if (issue.type === 'epic') {
      const group = buildEpicGroup(issue)
      groups.push(group)
      processedIds.add(issue.id)
      group.children.forEach(c => processedIds.add(c.id))
    } else {
      const parentId = getParentIdFromIssue(issue)

      if (parentId && visibleEpicIds.has(parentId)) {
        if (paginatedEpicIds.has(parentId)) continue
        if (processedIds.has(parentId)) continue

        // Orphan epic: epic itself was filtered out but a child is visible.
        const epic = epicById.get(parentId)
        if (!epic) {
          // Defensive: allIssues out of sync, epic object missing. Render as standalone.
          groups.push({ epic: null, children: [issue], childCount: 0, closedChildCount: 0 })
          processedIds.add(issue.id)
          continue
        }

        const group = buildEpicGroup(epic)
        groups.push(group)
        processedIds.add(parentId)
        group.children.forEach(c => processedIds.add(c.id))
        continue
      }

      groups.push({
        epic: null,
        children: [issue],
        childCount: 0,
        closedChildCount: 0,
      })
      processedIds.add(issue.id)
    }
  }

  return groups
}

/** Count the same status groups as the KPI filters, with literal names for legacy callers. */
export function computeStatsFromIssues(issues: Issue[], statuses?: StatusMeta[]): DashboardStats {
  const stats: DashboardStats = {
    total: 0,
    open: 0,
    inProgress: 0,
    inReview: 0,
    blocked: 0,
    closed: 0,
    deferred: 0,
    workflow: 0,
    ready: 0,
    byType: Object.create(null),
    byPriority: { p0: 0, p1: 0, p2: 0, p3: 0, p4: 0 },
  }

  for (const type of LEGACY_ISSUE_TYPES) stats.byType[type] = 0

  // Category-mode: use statuses map for full category-based routing.
  // Legacy-mode: fall back to literal status names for backward compat (unit tests, etc.).
  const useCategoryMode = !!statuses
  const activeSet = useCategoryMode ? new Set(computeActiveStatuses(statuses!)) : null
  const wipKpiSet = useCategoryMode ? new Set(computeInProgressKpiStatuses(statuses!)) : null
  const frozenKpiSet = useCategoryMode ? new Set(computeFrozenKpiStatuses(statuses!)) : null
  const doneSet = useCategoryMode ? new Set(computeDoneStatuses(statuses!)) : null
  const workflowSet = statuses ? new Set(computeWorkflowStatuses(statuses)) : null

  for (const issue of issues) {
    if (isSystemIssueType(issue.type)) continue
    stats.total++
    if (workflowSet ? workflowSet.has(issue.status) : isIssueWorkflow(issue)) {
      stats.workflow++
    }

    // isIssueBlocked MUST be checked first: in_progress+blockedBy → blocked (not inProgress)
    if (isIssueBlocked(issue)) {
      stats.blocked++
    } else if (REVIEW_SET.has(issue.status)) {
      stats.inReview++
    } else if (useCategoryMode) {
      // Category-mode: route by category. Unknown/stale statuses are silently dropped.
      if (activeSet!.has(issue.status)) stats.open++
      else if (wipKpiSet!.has(issue.status)) stats.inProgress++
      else if (doneSet!.has(issue.status)) stats.closed++
      else if (frozenKpiSet!.has(issue.status)) stats.deferred++
    } else {
      // Legacy literal-fallback (backward compat, used when statuses not provided)
      switch (issue.status) {
        case 'open': stats.open++; break
        case 'in_progress': stats.inProgress++; break
        case 'closed': stats.closed++; break
        default:
          if (issue.status === 'deferred') stats.deferred++
          break
      }
    }

    stats.byType[issue.type] = (stats.byType[issue.type] ?? 0) + 1

    if (issue.priority in stats.byPriority) {
      stats.byPriority[issue.priority]++
    }
  }

  return stats
}

/**
 * Compute ready-to-work issues: open (not blocked) with no blockers.
 * Used client-side in probe mode where `bd ready` is not available.
 */
export function computeReadyIssues(issues: Issue[]): Issue[] {
  return issues.filter(i =>
    i.status === 'open' && (!i.blockedBy || i.blockedBy.length === 0),
  )
}

/**
 * Set-equality check for status arrays: order does not matter.
 */
export function isStatusSetEqual(selected: readonly IssueStatus[], expected: readonly IssueStatus[]): boolean {
  if (selected.length !== expected.length) return false
  const set = new Set(selected)
  return expected.every(s => set.has(s))
}

/** Internal: equality check against a pre-built selected-set, avoids rebuilding the Set per call. */
function setEqualsExpected(selSet: ReadonlySet<IssueStatus>, expected: readonly IssueStatus[]): boolean {
  if (selSet.size !== expected.length) return false
  return expected.every(s => selSet.has(s))
}

/** Shape of the category-resolved KPI sets passed to resolveKpiFilter. */
export interface KpiStatusSets {
  inProgress: IssueStatus[]
  frozen: IssueStatus[]
  done: IssueStatus[]
}

/** Input bundle for resolveKpiFilter — all data needed to detect the active card. */
export interface KpiResolverInputs {
  selected: IssueStatus[]
  workflowStatuses: IssueStatus[]
  allStatuses: IssueStatus[]
  sets: KpiStatusSets
}

/** KPI card identifier (matches the union used in handleKpiClick). */
export type KpiFilter = 'total' | 'ready' | 'in_progress' | 'in_review' | 'blocked' | 'deferred' | 'workflow' | 'done'

/**
 * Resolve which KPI card is currently active based on the selected status filter.
 *
 * Policy: strict set-equality. If the filter contains a subset/superset of a card's
 * status set (e.g. user manually picked one custom status out of many), no card is
 * highlighted (returns null). This avoids false positives with custom statuses.
 */
export function resolveKpiFilter(input: KpiResolverInputs): KpiFilter | null {
  const { selected: sel, workflowStatuses, allStatuses, sets } = input
  if (sel.length === 0) return 'workflow'
  const selSet = new Set(sel)
  if (setEqualsExpected(selSet, workflowStatuses)) return 'workflow'
  if (setEqualsExpected(selSet, allStatuses)) return 'total'
  if (setEqualsExpected(selSet, sets.done)) return 'done'
  if (setEqualsExpected(selSet, sets.inProgress)) return 'in_progress'
  if (setEqualsExpected(selSet, sets.frozen)) return 'deferred'
  if (sel.length === 1 && sel[0] === 'blocked') return 'blocked'
  if (setEqualsExpected(selSet, REVIEW_CHAIN_STATUSES)) return 'in_review'
  return null
}
