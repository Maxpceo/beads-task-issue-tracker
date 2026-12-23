import { computed, ref, watch, type Ref } from 'vue'
import { isSystemIssueType, type Issue, type DashboardStats } from '~/types/issue'
import { bdMergeSlot, type MergeSlot, bdReady, logFrontend, type PollData } from '~/utils/bd-api'
import { applyExclusions, computeStatsFromIssues, isIssueBlocked } from '~/utils/issue-helpers'
import { computeInProgressKpiStatuses } from '~/utils/workflow-statuses'
import { useBeadsPath } from '~/composables/useBeadsPath'
import { useExclusionFilters } from '~/composables/useExclusionFilters'
import { useStatuses } from '~/composables/useStatuses'

type ReadyData = Pick<PollData, 'readyIssues' | 'readyError'>

// A dialog's direct refresh and the page's background poll update the same snapshot.
let readyRequest = 0
const snapshot = ref<(ReadyData & { path: string }) | null>(null)

/** Identity changes only on a published Ready result, not a list-only read. */
export const readySnapshot = () => snapshot.value

/** Use the live list: actions in issue dialogs can replace the entire array between polls. */
export function useDashboard(issues: Ref<Issue[]>) {
  const isLoading = ref(false)
  const { beadsPath } = useBeadsPath()
  const { exclusions } = useExclusionFilters()
  const { statuses } = useStatuses()

  const slot = ref<MergeSlot | { state: 'loading' | 'error' }>({ state: 'loading' })
  const holder = computed(() => slot.value.state === 'held' ? slot.value.holder : undefined)
  let slotRequest = 0
  watch(beadsPath, () => {
    readyRequest++
    slotRequest++
    slot.value = { state: 'loading' }
  }, { flush: 'sync' })

  const refreshSlot = async (poll?: Pick<PollData, 'includesInfra' | 'openIssues' | 'closedIssues'>) => {
    const request = ++slotRequest
    // Never infer the holder from list data. Only reuse a confirmed absence
    // while the fresh list (before exclusions) has no candidate or parse gaps.
    if (slot.value.state === 'missing' && poll?.includesInfra) {
      const needsCheck = (row: Issue) => row.listIncomplete || row.id.endsWith('-merge-slot') || row.labels?.includes('gt:slot')
      if (!poll.openIssues.some(needsCheck) && !poll.closedIssues.some(needsCheck)) return
    }
    const path = beadsPath.value
    try {
      const result = await bdMergeSlot(path)
      if (request === slotRequest && path === beadsPath.value) slot.value = result
    } catch {
      if (request === slotRequest && path === beadsPath.value) slot.value = { state: 'error' }
    }
  }

  const current = computed(() => snapshot.value?.path === beadsPath.value ? snapshot.value : null)
  const error = computed(() => current.value?.readyError ?? null)
  const visible = (rows: Issue[]) => applyExclusions(rows, exclusions.value).filter(issue => !isSystemIssueType(issue.type))
  const readyIssues = computed(() => current.value?.readyIssues ? visible(current.value.readyIssues) : [])

  // A warm issue snapshot can arrive before bd statuses. Recompute locally when the catalog changes.
  const visibleIssues = computed(() => current.value ? visible(issues.value) : null)
  const stats = computed<DashboardStats | null>(() => {
    if (!visibleIssues.value) return null
    const ready = current.value?.readyIssues ? readyIssues.value.length : null
    return { ...computeStatsFromIssues(visibleIssues.value, statuses.value), ready }
  })
  const inProgressIssues = computed(() => {
    const group = computeInProgressKpiStatuses(statuses.value)
    return (visibleIssues.value ?? []).filter(issue => group.includes(issue.status) && !isIssueBlocked(issue))
  })
  const blockedIssues = computed(() => (visibleIssues.value ?? []).filter(isIssueBlocked))

  const updateFromPollData = ({ readyIssues, readyError }: ReadyData) => {
    readyRequest++
    snapshot.value = { path: beadsPath.value, readyIssues, readyError }
  }

  const fetchStats = async () => {
    isLoading.value = true
    const request = ++readyRequest
    const pathAtStart = beadsPath.value
    try {
      const readyIssues = await bdReady(pathAtStart && pathAtStart !== '.' ? pathAtStart : undefined)
      if (request !== readyRequest || beadsPath.value !== pathAtStart) {
        logFrontend('debug', `[fetchStats] bail: path ${pathAtStart}→${beadsPath.value}`).catch(() => {})
        return
      }
      updateFromPollData({ readyIssues })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (request !== readyRequest || beadsPath.value !== pathAtStart) {
        logFrontend('warn', `[fetchStats] suppressed stale-path error: ${msg} (was=${pathAtStart})`).catch(() => {})
        return
      }
      updateFromPollData({ readyIssues: null, readyError: msg })
    } finally {
      if (beadsPath.value === pathAtStart) isLoading.value = false
    }
  }

  const clearStats = () => {
    readyRequest++
    snapshot.value = null
  }

  return {
    stats,
    visibleIssues,
    slot,
    holder,
    refreshSlot,
    readyIssues,
    inProgressIssues,
    blockedIssues,
    isLoading,
    error,
    fetchStats,
    computeStatsFromIssues,
    updateFromPollData,
    clearStats,
  }
}
