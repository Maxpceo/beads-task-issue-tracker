import { computed, ref, type Ref } from 'vue'
import { isSystemIssueType, type Issue, type DashboardStats } from '~/types/issue'
import { bdReady, logFrontend } from '~/utils/bd-api'
import { applyExclusions, computeStatsFromIssues, isIssueBlocked } from '~/utils/issue-helpers'
import { computeInProgressKpiStatuses } from '~/utils/workflow-statuses'
import { useBeadsPath } from '~/composables/useBeadsPath'
import { useExclusionFilters } from '~/composables/useExclusionFilters'
import { useStatuses } from '~/composables/useStatuses'

/** Use the live list: actions in issue dialogs can replace the entire array between polls. */
export function useDashboard(issues: Ref<Issue[]>) {
  const loadedPath = ref<string | null>(null)
  const readyIssues = ref<Issue[]>([])
  const isLoading = ref(false)
  const error = ref<string | null>(null)

  const { beadsPath } = useBeadsPath()
  const { exclusions } = useExclusionFilters()
  const { statuses } = useStatuses()

  // A warm issue snapshot can arrive before bd statuses. Recompute locally when the catalog changes.
  const visibleIssues = computed(() => {
    if (loadedPath.value !== beadsPath.value) return null
    return applyExclusions(issues.value, exclusions.value).filter(issue => !isSystemIssueType(issue.type))
  })
  const stats = computed<DashboardStats | null>(() => {
    if (!visibleIssues.value) return null
    return { ...computeStatsFromIssues(visibleIssues.value, statuses.value), ready: readyIssues.value.length }
  })
  const inProgressIssues = computed(() => {
    const group = computeInProgressKpiStatuses(statuses.value)
    return (visibleIssues.value ?? []).filter(issue => group.includes(issue.status) && !isIssueBlocked(issue))
  })
  const blockedIssues = computed(() => (visibleIssues.value ?? []).filter(isIssueBlocked))

  // Helper to get the current path
  const getPath = () => beadsPath.value && beadsPath.value !== '.' ? beadsPath.value : undefined

  // Prefetch bdReady data — call this before fetchIssues to overlap the two API calls
  const prefetchReady = () => bdReady(getPath()).catch(() => [] as Issue[])

  // Optional prefetchedReady: a Promise<Issue[]> from prefetchReady() already in flight
  const fetchStats = async (prefetchedReady?: Promise<Issue[]>) => {
    isLoading.value = true
    error.value = null
    const pathAtStart = beadsPath.value

    try {
      // Use prefetched ready data if available, otherwise fetch now
      const readyData = prefetchedReady
        ? await prefetchedReady
        : await bdReady(getPath())

      if (beadsPath.value !== pathAtStart) {
        logFrontend('debug', `[fetchStats] bail: path ${pathAtStart}→${beadsPath.value}`).catch(() => {})
        return
      }

      // Compute stats from issues only after the path-guard — otherwise a stale
      // call from an old project would overwrite the current project's stats
      // before bailing out.
      updateFromPollData(readyData)
    } catch (e) {
      if (beadsPath.value !== pathAtStart) {
        const msg = e instanceof Error ? e.message : String(e)
        logFrontend('warn', `[fetchStats] suppressed stale-path error: ${msg} (was=${pathAtStart})`).catch(() => {})
        return
      }
      error.value = e instanceof Error ? e.message : 'Failed to fetch dashboard stats'
    } finally {
      if (beadsPath.value === pathAtStart) {
        isLoading.value = false
      }
    }
  }

  /**
   * Update dashboard from pre-fetched poll data (no API calls needed).
   * Used by the batched polling system to avoid separate bdReady call.
   */
  const updateFromPollData = (readyData: Issue[]) => {
    loadedPath.value = beadsPath.value
    readyIssues.value = (readyData ?? []).filter(issue => !isSystemIssueType(issue.type))
  }

  // Clear all stats data (used when removing last favorite)
  const clearStats = () => {
    loadedPath.value = null
    readyIssues.value = []
    error.value = null
  }

  return {
    stats,
    readyIssues,
    inProgressIssues,
    blockedIssues,
    isLoading,
    error,
    prefetchReady,
    fetchStats,
    computeStatsFromIssues,
    updateFromPollData,
    clearStats,
  }
}
