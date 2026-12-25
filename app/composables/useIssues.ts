import { ref, computed, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { isSystemIssueType, type Issue, type CreateIssuePayload, type UpdateIssuePayload } from '~/types/issue'
import { useNotification } from '~/composables/useNotification'
import { bdList, bdCount, bdShow, bdCreate, bdUpdate, bdClose, bdDelete, bdAddComment, bdAddDependency, bdRemoveDependency, bdAddRelation, bdRemoveRelation, bdCheckChanged, bdPollData, bdPollDataCached, logFrontend, type BdListOptions, type PollData } from '~/utils/bd-api'
import { useProjectStorage } from '~/composables/useProjectStorage'
import { indexMetadata, matchesMetadata, type MetadataCondition } from '~/utils/metadata'
import { overdueSelection } from '~/utils/issue-dates'
import { useDashboard } from '~/composables/useDashboard'
import {
  deduplicateIssues,
  linkParentsAndChildren,
  pruneClosedBlockers,
  naturalCompare,
  getParentIdFromIssue,
  compareChildIssues,
  statusOrder,
  priorityOrder,
  typeOrder,
  filterIssues as filterIssuesPure,
  sortIssues as sortIssuesPure,
  groupIssues as groupIssuesPure,
} from '~/utils/issue-helpers'
import { computeNotifyEvents, TOAST_KEY_TO_I18N } from '~/utils/notification-matrix'

export interface FetchOptions {
  ignoreFilters?: boolean
  silent?: boolean
  /** Подавить уведомления о переходах статусов (true при project switch — глушит «удалено» toast'ы от cross-project diff). */
  skipNotifications?: boolean
}

export interface PollOptions {
  fresh?: boolean
  afterWrite?: boolean
  onSuperseded?: () => void
  skipNotifications?: boolean
}

// Interface for hierarchical grouping of epics and their children
export interface IssueGroup {
  epic: Issue | null  // null for orphan issues (no parent, not an epic)
  children: Issue[]   // child issues of the epic
  childCount: number
  closedChildCount: number
  inProgressChild?: Pick<Issue, 'id' | 'title' | 'priority' | 'gates' | 'gatesStale' | 'status' | 'dueAt' | 'deferUntil'>
}

// Notifier for local write operations — armed by index.vue via setLocalWriteNotifier()
// so the change-detection backend suppresses the mtime-echo of our own writes.
let localWriteNotifier: (() => void) | null = null

export function setLocalWriteNotifier(fn: (() => void) | null) {
  localWriteNotifier = fn
}

// Shared state across all components (singleton pattern)
const issues = ref<Issue[]>([])
const metadataConditions = ref<MetadataCondition[]>([])
const overdueOnly = ref(false)
const readyOnly = ref(false)
const selectedIssue = ref<Issue | null>(null)
let detailRequest = 0
let listRequest = 0
let appliedList = 0
const listIncomplete = ref(true)

// A sparse list/show cannot remove either kind of blocking link.
function retainSparseLinks(row: Issue, previous?: Issue) {
  if (!previous || row.gates) return
  if (previous.gates) {
    row.gates = previous.gates
    row.gatesStale = true
  }
  if (row.dependencyCount !== 0 && previous.blockedBy?.length) {
    row.blockedBy = [...new Set([...(row.blockedBy ?? []), ...previous.blockedBy])]
  }
}

function liveFields(issue: Issue) {
  return [issue.metadata, issue.assignee, issue.heartbeatAt, issue.leaseExpiresAt, issue.dueAt, issue.deferUntil, issue.listIncomplete]
}
const isLoading = ref(false)
const isUpdating = ref(false)
const error = ref<string | null>(null)
const schemaRefusal = ref<{ path: string | null | undefined; current: string; required: string } | null>(null)

// Polling state for change detection
const lastKnownCount = ref<number>(0)
const lastKnownUpdated = ref<string | null>(null)

// Track newly added issue IDs for flash animation
const newlyAddedIds = ref<Set<string>>(new Set())

// Counter флаг для подавления дублирующего fetchIssues во время смены проекта.
// Используется как счётчик (а не boolean) для защиты от race на rapid switch A→B→C.
const projectSwitchingDepth = ref(0)
export const isProjectSwitching = computed(() => projectSwitchingDepth.value > 0)
export function beginProjectSwitch() {
  metadataConditions.value = []
  projectSwitchingDepth.value++
  appliedList = ++listRequest
  detailRequest++
  listIncomplete.value = true
}
export async function endProjectSwitch() {
  // nextTick даёт watch'ам на filters отработать с поднятым флагом до декремента,
  // защищая от async rehydrate из useProjectStorage после finally.
  await nextTick()
  projectSwitchingDepth.value = Math.max(0, projectSwitchingDepth.value - 1)
}

/**
 * Reset all module-scope refs to their initial state.
 * FOR TESTS ONLY — do not call in production code.
 */
export function resetForTests() {
  metadataConditions.value = []
  issues.value = []
  listIncomplete.value = true
  overdueOnly.value = false
  readyOnly.value = false
  selectedIssue.value = null
  isLoading.value = false
  isUpdating.value = false
  error.value = null
  schemaRefusal.value = null
  lastKnownCount.value = 0
  lastKnownUpdated.value = null
  newlyAddedIds.value = new Set()
  projectSwitchingDepth.value = 0
}

function mergePartialDetails<T extends { id: string }>(known: T[], incoming: T[]): T[] {
  return [...new Map([...known, ...incoming].map(item => [item.id, item])).values()]
}

const markAsNewlyAdded = (id: string) => {
  newlyAddedIds.value = new Set(newlyAddedIds.value).add(id)
  setTimeout(() => {
    const next = new Set(newlyAddedIds.value)
    next.delete(id)
    newlyAddedIds.value = next
  }, 3000)
}

// Pagination state
const pageSize = ref(50)
const currentPage = ref(1)
const sortField = useProjectStorage<string | null>('sortField', 'updatedAt')
const sortDirection = useProjectStorage<'asc' | 'desc'>('sortDirection', 'desc')
const floatActiveToTop = useProjectStorage<boolean>('floatActiveToTop', true)

// Epic expand/collapse state (persisted per project) - default to expanded (true)
const expandedEpics = useProjectStorage<Record<string, boolean>>('expandedEpics', {})

const isEpicExpanded = (epicId: string) => {
  // Default to expanded (true) if not explicitly set to false
  return expandedEpics.value[epicId] !== false
}

const toggleEpicExpand = (epicId: string) => {
  expandedEpics.value[epicId] = !isEpicExpanded(epicId)
}

const expandEpic = (epicId: string) => {
  expandedEpics.value[epicId] = true
}

/**
 * Separate composable for epic expand/collapse state.
 * Use this instead of useIssues() in components that only need
 * epic expand/collapse functionality (e.g., IssueTable.vue).
 * This avoids creating duplicate computed properties and watchers.
 */
export function useEpicExpand() {
  return { isEpicExpanded, toggleEpicExpand, expandEpic }
}

/**
 * Detect and notify status transitions (close, reopen, delete) between two issue snapshots.
 * @param skipNotifications — when true, all notifications are suppressed (used during project switch
 *   where diff inevitably sees previous project's issues as "deleted").
 */
export function notifyStatusTransitions(
  oldIssues: Issue[],
  newIssues: Issue[],
  t: (key: string, params?: Record<string, unknown>) => string,
  options?: { skipNotifications?: boolean },
) {
  const { skipNotifications = false } = options ?? {}
  if (skipNotifications) return

  const { success: notifySuccess } = useNotification()
  const events = computeNotifyEvents(oldIssues, newIssues)

  for (const event of events) {
    if (event.kind === 'created') {
      notifySuccess(t('notifications.issue.created', { id: event.id }), event.title, { issueId: event.id })
    } else if (event.kind === 'deleted') {
      notifySuccess(t('notifications.issue.deleted', { id: event.id }), event.title, { issueId: event.id })
    } else if (event.kind === 'statusTransition' && event.toastKey !== null) {
      notifySuccess(t(TOAST_KEY_TO_I18N[event.toastKey], { id: event.id }), event.title, { issueId: event.id })
    }
  }
}

/**
 * Project switch heuristic: old and new issue sets barely overlap relative to BOTH sizes.
 * Covers symmetric swap and asymmetric (big→small, small→big) — a plain ratio on one side
 * misclassifies the small→big case.
 */
function isProjectSwitchByOverlap(
  oldCount: number,
  newCount: number,
  addedCount: number,
): boolean {
  const commonCount = newCount - addedCount
  return commonCount < oldCount * 0.5 && commonCount < newCount * 0.5
}

export function useIssues() {
  const { t } = useI18n()
  const { filters, workflowStatuses } = useFilters()
  const { beadsPath } = useBeadsPath()
  const { checkError: checkRepairError } = useRepairDatabase()
  const { checkError: checkMigrateError } = useMigrateToDolt()

  const failedPollPath = ref<string | null>(null)
  const pollPathWarning = computed(() => failedPollPath.value === beadsPath.value
    ? t('page.pollPathUnavailable') : null)

  async function checkPollChanged(path = getPath()): Promise<boolean> {
    try {
      const changed = await bdCheckChanged(path)
      // Retry the read after recovery even if the restored manifest is identical.
      return path === getPath() && (changed || !!pollPathWarning.value)
    } catch {
      if (path === getPath()) failedPollPath.value = beadsPath.value
      return false
    }
  }

  const schemaWarning = computed(() => {
    const refusal = schemaRefusal.value
    return refusal && refusal.path === beadsPath.value
      ? t('page.dialogs.migration.schemaConsent', { current: refusal.current, required: refusal.required })
      : null
  })

  function loadFailure(e: unknown, fallback: string) {
    const message = e instanceof Error ? e.message : String(e)
    const consent = /^MIGRATE_CONSENT:(\d+):(\d+)$/.exec(message)
    if (consent) {
      schemaRefusal.value = { path: beadsPath.value, current: consent[1]!, required: consent[2]! }
      return schemaWarning.value
    }
    if (checkMigrateError(e, beadsPath.value)) return 'Database needs migration to Dolt backend.'
    if (checkRepairError(e)) return 'Database needs repair due to a schema migration issue.'
    return e instanceof Error ? e.message : fallback
  }
  const { exclusions } = useExclusionFilters()
  const { pinnedIssueIds } = usePinnedIssues()
  const dashboard = useDashboard(issues)
  const now = ref(Date.now())
  const overdue = computed(() => overdueSelection(dashboard.visibleIssues.value ?? [], now.value))

  // Helper to get the current path for IPC
  const getPath = () => beadsPath.value && beadsPath.value !== '.' ? beadsPath.value : undefined

  // A partial list cannot establish deletions, nor can recovery establish creations.
  const prepareList = (rows: Issue[], existing?: Map<string, Issue>) => {
    const partial = rows.some(row => row.listIncomplete)
    const canDiff = !partial && !listIncomplete.value && issues.value.length > 0
    listIncomplete.value = partial
    if (partial) {
      const known = existing ?? new Map(issues.value.map(issue => [issue.id, issue]))
      for (const row of rows) {
        if (!row.listIncomplete) continue
        const previous = known.get(row.id) ?? (selectedIssue.value?.id === row.id ? selectedIssue.value : null)
        row.metadata ??= previous?.metadata
        row.dueAt ??= previous?.dueAt
        row.deferUntil ??= previous?.deferUntil
        if (!row.assignee || !previous || previous.assignee !== row.assignee) continue
        row.heartbeatAt ??= previous.heartbeatAt
        row.leaseExpiresAt ??= previous.leaseExpiresAt
      }
    }
    return canDiff
  }

  // bd can add a comment without changing updated_at. Never replace the open
  // card with a list row: it may have counts but no bodies or reverse links.
  const refreshSelectedIssue = (rows: Issue[]) => {
    const current = selectedIssue.value
    if (!current) return
    const row = rows.find(i => i.id === current.id)
    if (!row) {
      if (!listIncomplete.value) selectIssue(null)
      return
    }
    if (row.gates) {
      current.gates = row.gates
      current.gatesStale = row.gatesStale
      current.blockedBy = row.blockedBy
    }
    current.metadata = row.metadata
    current.status = row.status
    current.dueAt = row.dueAt
    current.deferUntil = row.deferUntil
    current.assignee = row.assignee
    current.heartbeatAt = row.heartbeatAt
    current.leaseExpiresAt = row.leaseExpiresAt
    if (row.updatedAt !== current.updatedAt
      || (row.commentCount != null && row.commentCount !== (current.commentCount ?? current.comments.length))) {
      void fetchIssue(row.id, { preserveSelection: true })
    } else if (current.parent || current.children?.length || current.relations?.length) {
      // Linked titles and badges can change without touching the open issue.
      const byId = new Map(rows.map(issue => [issue.id, issue]))
      for (const link of [current.parent, ...(current.children ?? []), ...(current.relations ?? [])]) {
        if (!link) continue
        const fresh = byId.get(link.id)
        if (!fresh) continue
        link.title = fresh.title
        link.status = fresh.status
        link.priority = fresh.priority
      }
    }
  }

  const fetchIssues = async (options?: FetchOptions) => {
    const { ignoreFilters = false, silent = false, skipNotifications = false } = options ?? {}
    if (!silent) {
      isLoading.value = true
    }
    error.value = null
    const pathAtStart = beadsPath.value
    const request = ++listRequest

    try {
      // Single call with --all to get all issues (bd >= 0.55 fixed the --all flag)
      const path = getPath()
      const allIssues = await bdList({ path, includeAll: true })

      if (request < appliedList || beadsPath.value !== pathAtStart) {
        logFrontend('debug', `[fetchIssues] bail: path ${pathAtStart}→${beadsPath.value}`).catch(() => {})
        return
      }
      appliedList = request
      schemaRefusal.value = null

      const newIssues = deduplicateIssues(allIssues || [])
      const previous = new Map(issues.value.map(row => [row.id, row]))
      for (const row of newIssues) retainSparseLinks(row, previous.get(row.id))

      // Rebuild parent-child hierarchy (both explicit links and dot-notation derivation)
      // from the loaded data — no extra bdShow calls needed.
      linkParentsAndChildren(newIssues)

      pruneClosedBlockers(newIssues)

      const canDiff = prepareList(newIssues)
      // A manual read can supply searchable comments missing from the same poll revision.
      const signature = (i: Issue) => [i.id, i.updatedAt, i.status, i.commentCount, i.comments?.length ?? 0, ...liveFields(i), i.gates, i.gatesStale, i.blockedBy]
      const currentSignature = JSON.stringify(issues.value.map(signature))
      const newSignature = JSON.stringify(newIssues.map(signature))

      if (currentSignature !== newSignature) {
        // Detect status transitions and deletions (skip initial load and project switches)
        if (canDiff) {
          const existingIds = new Set(issues.value.map(i => i.id))
          const addedIds = newIssues.filter(i => !existingIds.has(i.id))

          const isProjectSwitch = isProjectSwitchByOverlap(
            issues.value.length,
            newIssues.length,
            addedIds.length,
          )
          if (!isProjectSwitch) {
            for (const issue of addedIds) {
              markAsNewlyAdded(issue.id)
            }

            notifyStatusTransitions(issues.value, newIssues, t, { skipNotifications })
          }
        }
        issues.value = newIssues
      }

      refreshSelectedIssue(newIssues)

      // Update polling state
      lastKnownCount.value = newIssues.length
      const maxUpdated = newIssues.reduce((max, issue) => {
        return issue.updatedAt > max ? issue.updatedAt : max
      }, '')
      lastKnownUpdated.value = maxUpdated || null

    } catch (e) {
      if (request < appliedList || beadsPath.value !== pathAtStart) {
        const msg = e instanceof Error ? e.message : String(e)
        logFrontend('warn', `[fetchIssues] suppressed stale-path error: ${msg} (was=${pathAtStart})`).catch(() => {})
        return
      }
      listIncomplete.value = true
      error.value = loadFailure(e, 'Failed to fetch issues')
    } finally {
      if (!silent && beadsPath.value === pathAtStart) {
        isLoading.value = false
      }
    }
  }

  /**
   * Fetch all poll data in a single batched IPC call.
   * Used by the polling system for lower overhead (1 IPC instead of 3).
   * Returns the poll response so a Ready failure is distinct from a list failure.
   * @param options.skipNotifications — передаётся true при project switch чтобы заглушить
   *   «задача удалена» toast'ы, вызванные diff'ом между проектами.
   */
  const fetchPollData = async (options?: PollOptions): Promise<PollData | null> => {
    error.value = null
    const pathAtStart = beadsPath.value
    const request = ++listRequest
    const perfStart = performance.now()
    let perfIpc = 0
    try {
      if (options?.afterWrite) localWriteNotifier?.()
      const path = getPath()
      const tIpc = performance.now()
      const data = options?.fresh ? await bdPollData(path, true) : await bdPollData(path)
      perfIpc = performance.now() - tIpc

      if (request < appliedList || beadsPath.value !== pathAtStart) {
        options?.onSuperseded?.()
        logFrontend('debug', `[fetchPollData] bail: path ${pathAtStart}→${beadsPath.value}`).catch(() => {})
        return null
      }
      failedPollPath.value = null
      appliedList = request
      schemaRefusal.value = null

      const mergedIssues = [...(data.openIssues || []), ...(data.closedIssues || [])]
      const newIssues = deduplicateIssues(mergedIssues)

      linkParentsAndChildren(newIssues)

      // Retain links only when the source cannot establish removal.
      const existingMap = new Map(issues.value.map(i => [i.id, i]))
      const canDiff = prepareList(newIssues, existingMap)
      for (const issue of newIssues) {
        const existing = existingMap.get(issue.id)
        if (existing) {
          // Poll rows can omit comment bodies even when only a claim changed.
          if (!issue.comments.length && existing.comments.length && issue.updatedAt === existing.updatedAt
            && (issue.commentCount ?? existing.comments.length) === (existing.commentCount ?? existing.comments.length)) {
            issue.comments = existing.comments
            issue.commentsIncomplete = existing.commentsIncomplete
          }
          retainSparseLinks(issue, existing)
          if (!issue.blocks && existing.blocks) {
            issue.blocks = [...existing.blocks]
          }
        }
      }

      pruneClosedBlockers(newIssues)

      // Only update if data actually changed
      // Signature includes status+priority+title so probe mode (no updatedAt) still detects changes
      const sig = (i: Issue) => JSON.stringify([i.id, i.updatedAt, i.status, i.priority, i.commentCount, i.title, ...liveFields(i), i.gates, i.gatesStale, i.blockedBy])
      const currentSignature = JSON.stringify(issues.value.map(sig))
      const newSignature = JSON.stringify(newIssues.map(sig))

      if (currentSignature !== newSignature) {
        // Detect newly added + externally modified issues (skip initial load)
        if (canDiff) {
          const existingSigs = new Map(issues.value.map(i => [i.id, sig(i)]))
          const addedIds: string[] = []
          const modifiedIds: string[] = []

          for (const issue of newIssues) {
            const oldSig = existingSigs.get(issue.id)
            if (!oldSig) {
              addedIds.push(issue.id)
            } else if (oldSig !== sig(issue)) {
              modifiedIds.push(issue.id)
            }
          }

          const isProjectSwitch = isProjectSwitchByOverlap(
            issues.value.length,
            newIssues.length,
            addedIds.length,
          )
          if (!isProjectSwitch) {
            for (const id of [...addedIds, ...modifiedIds]) {
              markAsNewlyAdded(id)
            }
            notifyStatusTransitions(issues.value, newIssues, t, { skipNotifications: options?.skipNotifications })
          }
        }
        issues.value = newIssues
      }

      refreshSelectedIssue(newIssues)

      // Update polling state
      lastKnownCount.value = newIssues.length
      const maxUpdated = newIssues.reduce((max, issue) => {
        return issue.updatedAt > max ? issue.updatedAt : max
      }, '')
      lastKnownUpdated.value = maxUpdated || null

      const perfTotal = performance.now() - perfStart
      const perfProcess = perfTotal - perfIpc
      logFrontend(
        'debug',
        `[perf:fetchPollData] ipc=${perfIpc.toFixed(0)}ms process=${perfProcess.toFixed(0)}ms total=${perfTotal.toFixed(0)}ms count=${newIssues.length}`,
      ).catch(() => {})

      return data
    } catch (e) {
      if (request < appliedList || beadsPath.value !== pathAtStart) {
        const msg = e instanceof Error ? e.message : String(e)
        options?.onSuperseded?.()
        logFrontend('warn', `[fetchPollData] suppressed stale-path error: ${msg} (was=${pathAtStart})`).catch(() => {})
        return null
      }
      if (e === 'POLL_PATH_UNAVAILABLE') {
        failedPollPath.value = pathAtStart
        return null
      }
      listIncomplete.value = true
      error.value = loadFailure(e, 'Failed to fetch poll data')
      return null
    }
  }

  /**
   * Stale-while-revalidate warm-up on project switch: reads a disk-cached PollData
   * snapshot and returns the prepared issue list + ready list so the caller can decide
   * whether to apply it (after checking its own generation guard). Does NOT mutate any
   * reactive state — this avoids a race where a slow warm-up for project B returns
   * after the user has already switched to project C and leaks B's data into C's UI.
   * Returns `null` if no usable cache exists.
   */
  const warmUpFromCache = async (
    cwd: string,
  ): Promise<{ issues: Issue[]; readyIssues: Issue[] } | null> => {
    const perfStart = performance.now()
    const data = await bdPollDataCached(cwd)
    const perfIpc = performance.now() - perfStart

    let count = 0
    let result: { issues: Issue[]; readyIssues: Issue[] } | null = null
    if (data?.readyIssues) {
      const mergedIssues = [...(data.openIssues || []), ...(data.closedIssues || [])]
      const newIssues = deduplicateIssues(mergedIssues)

      linkParentsAndChildren(newIssues)
      pruneClosedBlockers(newIssues)

      count = newIssues.length
      result = { issues: newIssues, readyIssues: data.readyIssues }
    }

    const perfTotal = performance.now() - perfStart
    const perfProcess = perfTotal - perfIpc
    logFrontend(
      'info',
      `[perf:warmUpFromCache] ipc=${perfIpc.toFixed(0)}ms process=${perfProcess.toFixed(0)}ms total=${perfTotal.toFixed(0)}ms count=${count} hit=${data !== null}`,
    ).catch(() => {})

    return result
  }

  /**
   * Apply a warm-up snapshot to reactive state. Split from `warmUpFromCache` so the
   * caller can re-check its generation guard between the (async) fetch and the
   * (synchronous) mutation. Mirrors the trailing "update polling state" block of
   * `fetchPollData` for symmetry.
   */
  const applyWarmUpSnapshot = (snapshot: { issues: Issue[]; readyIssues: Issue[] }) => {
    listIncomplete.value = true
    issues.value = snapshot.issues
    lastKnownCount.value = snapshot.issues.length
    const maxUpdated = snapshot.issues.reduce(
      (max, issue) => (issue.updatedAt > max ? issue.updatedAt : max),
      '',
    )
    lastKnownUpdated.value = maxUpdated || null
    return snapshot
  }

  // Check if there are changes without fetching full list
  const checkForChanges = async (): Promise<boolean> => {
    try {
      const data = await bdCount(getPath())

      const hasChanges =
        data.count !== lastKnownCount.value ||
        data.lastUpdated !== lastKnownUpdated.value

      return hasChanges
    } catch {
      return false
    }
  }

  const showingReady = computed(() => readyOnly.value && !filters.value.search?.trim())
  const metadataIndex = computed(() => indexMetadata(
    isProjectSwitching.value ? [] : issues.value.filter(row => !isSystemIssueType(row.type)),
  ))
  const standardMatches = computed(() => overdueOnly.value
    ? issues.value.filter(row => overdue.value.ids.has(row.id))
    : filterIssuesPure(
      issues.value, filters.value, exclusions.value, workflowStatuses.value,
      showingReady.value ? dashboard.readyIssues.value : undefined,
    )
  )

  const filteredIssues = computed(() => metadataConditions.value.length
    ? standardMatches.value.filter(row => matchesMetadata(metadataIndex.value.get(row.id), metadataConditions.value))
    : standardMatches.value,
  )

  // Computed for sorted issues (default: updatedAt DESC, null = no sort)
  const { getMeta } = useStatuses()
  const sortedIssues = computed(() =>
    sortIssuesPure(filteredIssues.value, sortField.value, sortDirection.value, pinnedIssueIds.value, {
      floatActive: floatActiveToTop.value,
      resolveCategory: (s) => getMeta(s)?.category,
    })
  )

  // Computed for paginated issues
  const paginatedIssues = computed(() => {
    const end = currentPage.value * pageSize.value
    return sortedIssues.value.slice(0, end)
  })

  // Computed for hierarchical grouping of epics and their children
  const groupedIssues = computed((): IssueGroup[] => {
    const restoreParents = !metadataConditions.value.length && !overdueOnly.value && !showingReady.value && !filters.value.assignee.length
    if (filters.value.assignee.length && !filters.value.search?.trim() && !overdueOnly.value) {
      const previewIds = new Set(filteredIssues.value.map(row => row.id))
      return groupIssuesPure(paginatedIssues.value, issues.value, restoreParents, previewIds)
    }
    const groups = groupIssuesPure(paginatedIssues.value, issues.value, restoreParents)
    if (metadataConditions.value.length || overdueOnly.value) {
      const matchingIds = metadataConditions.value.length ? new Set(filteredIssues.value.map(row => row.id)) : overdue.value.ids
      for (const group of groups) {
        if (group.inProgressChild && !matchingIds.has(group.inProgressChild.id)) {
          group.inProgressChild = metadataConditions.value.length
            ? group.children.find(child => child.status === 'in_progress')
            : undefined
        }
      }
    }
    return groups
  })

  const totalPages = computed(() =>
    Math.ceil(filteredIssues.value.length / pageSize.value)
  )

  const hasMore = computed(() =>
    currentPage.value < totalPages.value
  )

  // Pagination functions
  function loadMore() {
    if (hasMore.value) currentPage.value++
  }

  function resetPagination() {
    currentPage.value = 1
  }

  function setSort(field: string | null, direction: 'asc' | 'desc') {
    sortField.value = field
    sortDirection.value = direction
    resetPagination()
  }

  // Watch filters to reset pagination when they change
  watch(
    [() => filters.value, metadataConditions],
    () => {
      resetPagination()
    },
    { deep: true }
  )

  const fetchIssue = async (id: string, options?: { preserveSelection: boolean }) => {
    const request = ++detailRequest
    const listAtStart = appliedList
    error.value = null
    const pathAtStart = beadsPath.value

    try {
      const data = await bdShow(id, getPath())
      if (request !== detailRequest) return null

      if (beadsPath.value !== pathAtStart) {
        logFrontend('debug', `[fetchIssue] bail: path ${pathAtStart}→${beadsPath.value}`).catch(() => {})
        return null
      }

      if (data === null) {
        if (!options?.preserveSelection) selectedIssue.value = null
        error.value = `Issue ${id} not found`
        return null
      }

      if (data.id !== id) return null
      const listed = issues.value.find(issue => issue.id === id)
      if (listed) {
        if (listAtStart !== appliedList || data.metadata == null) data.metadata = listed.metadata
        if (listAtStart !== appliedList) data.status = listed.status
        if (listAtStart !== appliedList || data.dueAt == null) data.dueAt = listed.dueAt
        if (listAtStart !== appliedList || data.deferUntil == null) data.deferUntil = listed.deferUntil
      }
      if (listed?.gates && !listed.gatesStale && listAtStart !== appliedList) {
        data.gates = listed.gates
        data.blockedBy = listed.blockedBy
      } else {
        retainSparseLinks(data, listed)
      }
      if (listed && (listAtStart !== appliedList || data.assignee === listed.assignee)) {
        // A later list wins a race with show. A sparse show must not erase a known claim.
        if (listAtStart !== appliedList) data.assignee = listed.assignee
        if (listAtStart !== appliedList || data.heartbeatAt == null) data.heartbeatAt = listed.heartbeatAt
        if (listAtStart !== appliedList || data.leaseExpiresAt == null) data.leaseExpiresAt = listed.leaseExpiresAt
      }
      const previous = selectedIssue.value
      if (previous?.id === id) {
        if (data.commentsIncomplete) data.comments = mergePartialDetails(previous.comments, data.comments)
        if (data.dependentsIncomplete) {
          data.blocks = [...new Set([...(previous.blocks ?? []), ...(data.blocks ?? [])])]
          data.children = mergePartialDetails(previous.children ?? [], data.children ?? [])
        }
      }

      // show may supply just the parent ID. Use the list for display metadata
      // and only derive children when the CLI did not provide them.
      const parentId = getParentIdFromIssue(data)
      const parent = issues.value.find(i => i.id === parentId)
      if (parent) {
        data.parent = { id: parent.id, title: parent.title, status: parent.status, priority: parent.priority }
      }
      if (!data.children?.length) {
        const children = issues.value
          .filter(i => getParentIdFromIssue(i) === data.id)
          .map(i => ({ id: i.id, title: i.title, status: i.status, priority: i.priority }))
        if (children.length) {
          data.children = children
        }
      }

      pruneClosedBlockers([...issues.value, data])

      selectedIssue.value = data

      // Also update the issue in the issues array to keep in sync
      const index = issues.value.findIndex(i => i.id === id)
      if (index !== -1) {
        issues.value[index] = data
      }

      return data
    } catch (e) {
      if (request !== detailRequest) return null
      if (beadsPath.value !== pathAtStart) {
        const msg = e instanceof Error ? e.message : String(e)
        logFrontend('warn', `[fetchIssue] suppressed stale-path error: ${msg} (was=${pathAtStart})`).catch(() => {})
        return null
      }
      if (selectedIssue.value?.id === id) {
        selectedIssue.value = { ...selectedIssue.value, commentsIncomplete: true, dependentsIncomplete: true }
      }
      error.value = e instanceof Error ? e.message : String(e)
      return null
    }
  }

  const createIssue = async (payload: CreateIssuePayload) => {
    isLoading.value = true
    error.value = null

    try {
      const data = await bdCreate(payload, getPath())
      localWriteNotifier?.()
      if (data?.id) markAsNewlyAdded(data.id)
      await fetchIssues()
      return data
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to create issue'
      return null
    } finally {
      isLoading.value = false

    }
  }

  // System gates may be browsed, but ordinary issue actions must not bypass gate confirmation.
  const isGate = (id: string) => issues.value.some(row => row.id === id && row.type === 'gate')
    || (selectedIssue.value?.id === id && selectedIssue.value.type === 'gate')

  const updateIssue = async (id: string, payload: UpdateIssuePayload) => {
    if (isGate(id)) { error.value = t('gates.readonly'); return null }
    isUpdating.value = true
    error.value = null

    const path = getPath()
    try {
      if (payload.status === 'deferred') {
        const request = ++detailRequest
        const expected = payload.expectedClaim
        const current = path && expected ? await bdShow(id, path).catch(() => null) : null
        if (request !== detailRequest || path !== getPath() || selectedIssue.value?.id !== id) return null
        if (!expected || !current?.status?.trim() || current.id !== id || current.listIncomplete) {
          error.value = t('dates.claimUnverified')
          return null
        }
        if (current.status !== expected.status || (current.assignee ?? '') !== expected.assignee) {
          const { status, assignee, heartbeatAt, leaseExpiresAt } = current
          selectedIssue.value = { ...selectedIssue.value, status, assignee, heartbeatAt, leaseExpiresAt }
          error.value = t('dates.claimChanged')
          return null
        }
      }
      const data = await bdUpdate(id, payload, path)
      if (payload.status === 'deferred' && data?.status !== 'deferred') {
        error.value = t('dates.claimUnverified')
        return null
      }

      // Update local list directly with API response (no need to refetch)
      if (data) {
        localWriteNotifier?.()
        const index = issues.value.findIndex(i => i.id === id)
        if (index !== -1) {
          retainSparseLinks(data, issues.value[index])
          issues.value[index] = data
        }
        if (selectedIssue.value?.id === id) {
          selectedIssue.value = data
        }
        pruneClosedBlockers([...issues.value, data])
      }

      return data
    } catch (e) {
      if (e === 'DEFER_TARGET_CHANGED' && path === getPath() && selectedIssue.value?.id === id) {
        const current = await fetchIssue(id, { preserveSelection: true })
        error.value = t(current ? 'dates.claimChanged' : 'dates.claimUnverified')
      } else {
        error.value = e instanceof Error ? e.message : typeof e === 'string' ? e : null
      }
      return null
    } finally {
      isUpdating.value = false
    }
  }

  const closeIssue = async (id: string) => {
    if (isGate(id)) { error.value = t('gates.readonly'); return false }
    const path = getPath()
    isLoading.value = true
    error.value = null

    const dependentIds = issues.value
      .filter(i => i.blockedBy?.includes(id))
      .map(i => i.id)

    try {
      const result = await bdClose(id, path)
      const rows = Array.isArray(result) ? result : [result]
      if (!rows.some(row => row?.id === id && row.status === 'closed')) {
        throw new Error(t('notifications.issue.closeUnconfirmed', { id }))
      }
    } catch (e) {
      if (path === getPath()) {
        error.value = e instanceof Error ? e.message : String(e)
        isLoading.value = false
      }
      return false
    }

    try {
      // A confirmed write remains successful even if a subsequent refresh fails.
      if (path !== getPath()) return true
      localWriteNotifier?.()
      await fetchIssues()
      if (path !== getPath()) return true
      if (selectedIssue.value?.id === id) {
        await fetchIssue(id)
      }

      // Re-fetch dependent issues so their blockedBy is refreshed (#7)
      // Use bdShow directly to avoid overwriting selectedIssue
      for (const depId of dependentIds) {
        if (path !== getPath()) return true
        const fresh = await bdShow(depId, path)
        if (path !== getPath()) return true
        if (fresh) {
          const idx = issues.value.findIndex(i => i.id === depId)
          const existing = idx !== -1 ? issues.value[idx] : undefined
          if (existing) {
            existing.blockedBy = fresh.blockedBy
            existing.blocks = fresh.blocks
          }
          if (selectedIssue.value && selectedIssue.value.id === depId) {
            selectedIssue.value.blockedBy = fresh.blockedBy
            selectedIssue.value.blocks = fresh.blocks
          }
        }
      }

      pruneClosedBlockers(issues.value)
      if (selectedIssue.value) {
        pruneClosedBlockers([selectedIssue.value, ...issues.value])
      }

      return true
    } catch (e) {
      if (path === getPath()) error.value = loadFailure(e, String(e))
      return true
    } finally {
      if (path === getPath()) isLoading.value = false
    }
  }

  const deleteIssue = async (id: string) => {
    if (isGate(id)) { error.value = t('gates.readonly'); return false }
    isUpdating.value = true
    error.value = null

    try {
      await bdDelete(id, getPath())
      localWriteNotifier?.()

      // Remove from local list
      const index = issues.value.findIndex(i => i.id === id)
      if (index !== -1) {
        issues.value.splice(index, 1)
        lastKnownCount.value = issues.value.length
      }


      // Clear selection if deleted issue was selected
      if (selectedIssue.value?.id === id) {
        selectedIssue.value = null
      }

      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to delete issue'
      return false
    } finally {
      isUpdating.value = false

    }
  }

  const selectIssue = (issue: Issue | null) => {
    detailRequest++
    selectedIssue.value = issue
  }

  const addComment = async (id: string, content: string) => {
    const pathAtStart = beadsPath.value
    isUpdating.value = true
    error.value = null

    try {
      const result = await bdAddComment(id, content, getPath())
      if (!result.success) return false
      if (beadsPath.value !== pathAtStart) return true
      localWriteNotifier?.()

      // Refetch the issue to get updated comments
      if (selectedIssue.value?.id === id) {
        await fetchIssue(id)
      }

      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to add comment'
      return false
    } finally {
      isUpdating.value = false

    }
  }

  const addDependency = async (issueId: string, blockerId: string) => {
    if (isGate(issueId) || isGate(blockerId)) { error.value = t('gates.readonly'); return false }
    if (isUpdating.value) return false

    isUpdating.value = true
    error.value = null

    try {
      await bdAddDependency(issueId, blockerId, getPath())
      localWriteNotifier?.()

      // Refetch the issue to get updated dependencies
      if (selectedIssue.value?.id === issueId) {
        await fetchIssue(issueId)
      }

      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to add dependency'
      return false
    } finally {
      isUpdating.value = false

    }
  }

  const removeDependency = async (issueId: string, blockerId: string) => {
    if (isGate(issueId) || isGate(blockerId)) { error.value = t('gates.readonly'); return false }
    if (isUpdating.value) return false

    isUpdating.value = true
    error.value = null

    try {
      const path = getPath()
      const result = await bdRemoveDependency(issueId, blockerId, path)
      if (!result.success) return false
      if (path !== getPath()) return true
      localWriteNotifier?.()

      // Polls and partial detail reads reuse known links. Remove both cached directions first.
      for (const row of [...issues.value, selectedIssue.value]) {
        if (row?.id === issueId) row.blockedBy = row.blockedBy?.filter(id => id !== blockerId)
        if (row?.id === blockerId) row.blocks = row.blocks?.filter(id => id !== issueId)
      }
      const selected = selectedIssue.value?.id
      if (selected === issueId || selected === blockerId) {
        await fetchIssue(selected)
      }

      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to remove dependency'
      return false
    } finally {
      isUpdating.value = false

    }
  }

  const addRelation = async (issueId: string, targetId: string, relationType: string) => {
    if (isGate(issueId) || isGate(targetId)) { error.value = t('gates.readonly'); return false }
    if (isUpdating.value) return false

    isUpdating.value = true
    error.value = null

    try {
      await bdAddRelation(issueId, targetId, relationType, getPath())
      localWriteNotifier?.()

      // Refetch the issue to get updated relations
      if (selectedIssue.value?.id === issueId) {
        await fetchIssue(issueId)
      }

      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to add relation'
      return false
    } finally {
      isUpdating.value = false

    }
  }

  const removeRelation = async (sourceId: string, targetId: string) => {
    if (isGate(sourceId) || isGate(targetId)) { error.value = t('gates.readonly'); return false }
    if (isUpdating.value) return false

    isUpdating.value = true
    error.value = null

    try {
      await bdRemoveRelation(sourceId, targetId, getPath())
      localWriteNotifier?.()

      // Refetch the selected issue to get updated relations
      // (sourceId may be the selected issue or the target, depending on direction)
      const selected = selectedIssue.value?.id
      if (selected && (selected === sourceId || selected === targetId)) {
        await fetchIssue(selected)
      }

      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to remove relation'
      return false
    } finally {
      isUpdating.value = false

    }
  }

  // Clear all issues data (used when removing last favorite)
  const clearIssues = () => {
    appliedList = ++listRequest
    listIncomplete.value = true
    detailRequest++
    metadataConditions.value = []
    issues.value = []
    selectedIssue.value = null
    lastKnownCount.value = 0
    lastKnownUpdated.value = null
    error.value = null
    newlyAddedIds.value = new Set()
  }

  return {
    issues,
    listIncomplete,
    metadataConditions,
    metadataIndex,
    dashboard,
    now,
    overdue,
    overdueOnly,
    readyOnly,
    showingReady,
    filteredIssues,
    sortedIssues,
    paginatedIssues,
    groupedIssues,
    selectedIssue,
    isLoading,
    isUpdating,
    error,
    checkPollChanged,
    pollPathWarning,
    schemaWarning,
    // Pagination
    currentPage,
    pageSize,
    totalPages,
    hasMore,
    loadMore,
    resetPagination,
    sortField,
    sortDirection,
    floatActiveToTop,
    setSort,
    // Epic expand/collapse
    isEpicExpanded,
    toggleEpicExpand,
    expandEpic,
    // Actions
    fetchIssues,
    fetchPollData,
    warmUpFromCache,
    applyWarmUpSnapshot,
    fetchIssue,
    createIssue,
    updateIssue,
    closeIssue,
    deleteIssue,
    selectIssue,
    addComment,
    addDependency,
    removeDependency,
    addRelation,
    removeRelation,
    checkForChanges,
    clearIssues,
    newlyAddedIds,
  }
}
