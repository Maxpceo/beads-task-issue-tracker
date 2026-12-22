import { shallowReactive, watch, type Ref } from 'vue'
import type { HistorySources, Issue } from '~/types/issue'
import { bdHistory } from '~/utils/bd-api'
import { assignmentHistory, historyFeed } from '~/utils/issue-history'

type Tab = 'card' | 'history' | 'assignments'

function initialState(tab: Tab = 'card') {
  return {
    tab, loading: tab !== 'card', errors: [] as { source: keyof HistorySources; message: string }[],
    feed: null as ReturnType<typeof historyFeed> | null,
    assignments: null as ReturnType<typeof assignmentHistory> | null,
  }
}

/** No background reads. Invalidate synchronously, including A → B → A in a single tick. */
export function useIssueHistory(path: Ref<string>, selected: Ref<Issue | null>) {
  const state = shallowReactive(initialState())
  let generation = 0
  watch([path, () => selected.value?.id], () => open('card'), { flush: 'sync' })

  async function open(tab: Tab) {
    const request = ++generation
    Object.assign(state, initialState(tab))
    if (tab === 'card') return
    const id = selected.value?.id
    const cwd = path.value
    const errors: typeof state.errors = []
    async function read<K extends keyof HistorySources>(source: K) {
      try {
        if (!id || !cwd || cwd === '.') throw new Error('INVALID_HISTORY_CONTEXT')
        return await bdHistory(id, cwd, source)
      } catch (error) {
        errors.push({ source, message: String(error) })
        return null
      }
    }
    const [versions, events, comments] = await Promise.all([
      read('versions'), tab === 'history' ? read('events') : null, tab === 'history' ? read('comments') : null,
    ])
    if (request !== generation) return
    if (versions) state.assignments = assignmentHistory(versions)
    if (events || comments) {
      const feed = historyFeed(events ?? [], comments ?? [])
      const ids = new Set(comments?.flatMap(row => row?.id == null ? [] : [String(row.id)]))
      state.feed = {
        entries: feed.entries,
        // A same-issue detail read can finish after the history request.
        get partial() {
          const issue = selected.value
          return feed.partial || ids.size < (issue?.commentCount ?? 0)
            || !!issue?.comments?.some(comment => !ids.has(comment.id))
        },
      }
    }
    state.errors = errors
    state.loading = false
  }
  return { state, open }
}
