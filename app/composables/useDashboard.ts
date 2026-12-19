import { computed, ref, type Ref } from 'vue'
import { isSystemIssueType, type Issue, type DashboardStats } from '~/types/issue'
import { bdReady, logFrontend, type PollData } from '~/utils/bd-api'
import { applyExclusions, computeStatsFromIssues, isIssueBlocked } from '~/utils/issue-helpers'
import { computeInProgressKpiStatuses } from '~/utils/workflow-statuses'
import { useBeadsPath } from '~/composables/useBeadsPath'
import { useExclusionFilters } from '~/composables/useExclusionFilters'
import { useStatuses } from '~/composables/useStatuses'

type ReadyData = Pick<PollData, 'readyIssues' | 'readyError'>

// A dialog's direct refresh and the page's background poll update the same snapshot.
const snapshot = ref<(ReadyData & { path: string }) | null>(null)

/** Use the live list: actions in issue dialogs can replace the entire array between polls. */
export function useDashboard(issues: Ref<Issue[]>) {
  const isLoading = ref(false)
  const { beadsPath } = useBeadsPath()
  const { exclusions } = useExclusionFilters()
  const { statuses } = useStatuses()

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
    snapshot.value = { path: beadsPath.value, readyIssues, readyError }
  }

  const fetchStats = async () => {
    isLoading.value = true
    const pathAtStart = beadsPath.value
    try {
      const readyIssues = await bdReady(pathAtStart && pathAtStart !== '.' ? pathAtStart : undefined)
      if (beadsPath.value !== pathAtStart) {
        logFrontend('debug', `[fetchStats] bail: path ${pathAtStart}→${beadsPath.value}`).catch(() => {})
        return
      }
      updateFromPollData({ readyIssues })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (beadsPath.value !== pathAtStart) {
        logFrontend('warn', `[fetchStats] suppressed stale-path error: ${msg} (was=${pathAtStart})`).catch(() => {})
        return
      }
      updateFromPollData({ readyIssues: null, readyError: msg })
    } finally {
      if (beadsPath.value === pathAtStart) isLoading.value = false
    }
  }

  const clearStats = () => {
    snapshot.value = null
  }

  return {
    stats,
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
