import { nextTick, reactive, watch, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Issue } from '~/types/issue'
import { readySnapshot } from '~/composables/useDashboard'
import type { useIssues } from '~/composables/useIssues'
import { bdIssueDate, type DateAction } from '~/utils/bd-api'
import { confirmsDate, dateWarnings, localInput, offsetTimestamp } from '~/utils/issue-dates'
import { claimTime } from '~/utils/owners'

function initialState() {
  return { field: null as 'due' | 'defer' | null, input: '', pending: null as DateAction | null,
    busy: false, error: '', result: '' }
}

/** A card draft survives layout switches and external reads, never a project/ID switch. */
export function useIssueDates(path: Ref<string>, selected: Ref<Issue | null>,
  poll: ReturnType<typeof useIssues>['fetchPollData'], updateReady: ReturnType<typeof useIssues>['dashboard']['updateFromPollData']) {
  const { t } = useI18n()
  const state = reactive(initialState())
  let original: string | null | undefined
  let quickAt: string | undefined
  let project = 0
  let card = 0
  function cancel() {
    quickAt = undefined
    Object.assign(state, initialState())
  }
  watch(() => state.input, () => { quickAt = undefined }, { flush: 'sync' })
  watch(path, () => { project++; cancel() }, { flush: 'sync' })
  watch(() => selected.value?.id, () => { card++; cancel() }, { flush: 'sync' })
  watch([() => selected.value?.status, () => selected.value?.assignee, () => selected.value?.dueAt,
    () => selected.value?.deferUntil, () => state.input], () => {
    state.pending = null
    state.result = ''
  }, { flush: 'sync' })

  function edit(field: 'due' | 'defer') {
    cancel()
    state.field = field
    original = field === 'due' ? selected.value?.dueAt : selected.value?.deferUntil
    const at = claimTime(original)
    state.input = at === null ? '' : localInput(new Date(at))
  }
  function quickPick(hours: number) {
    // bd stores whole seconds. Never reparse a repeated local hour to recover the instant.
    const date = new Date(Date.now() + hours * 3600000)
    state.input = localInput(date)
    quickAt = offsetTimestamp(date) ?? undefined
  }
  function save() {
    const initialTime = claimTime(original)
    if (!quickAt && initialTime !== null && state.input === localInput(new Date(initialTime))) {
      cancel()
      return
    }
    const at = quickAt ?? offsetTimestamp(state.input)
    if (!at || !state.field) { state.error = t('dates.invalid'); return }
    return submit({ kind: state.field, at })
  }
  async function submit(action: DateAction) {
    const issue = selected.value
    if (!issue || state.busy) return
    state.error = state.result = ''
    if (state.field && original !== (state.field === 'due' ? issue.dueAt : issue.deferUntil)) {
      state.pending = null
      state.error = t('dates.unknown')
      return
    }
    if (action.kind === 'defer' && Date.parse(action.at) <= Date.now()) {
      state.pending = null
      state.error = t('dates.past')
      return
    }
    const { claim, conflict } = dateWarnings(issue, action)
    if ((claim || conflict) && action !== state.pending) {
      state.pending = action
      return
    }
    state.pending = null
    state.busy = true
    const generation = project
    const selection = card
    const before = { ...issue }
    let failure = ''
    let response: Issue | undefined
    try {
      try { response = await bdIssueDate(path.value, before, action) }
      catch (e) { failure = String(e) }
      if (project !== generation) return
      const previousReady = readySnapshot()
      let superseded = false
      const data = await poll({ fresh: true, afterWrite: true, onSuperseded: () => { superseded = true } })
      if (project !== generation) return
      if (!superseded || previousReady === readySnapshot()) {
        updateReady(data ?? { readyIssues: null, readyError: t('dates.unknown') })
      }
      if (card !== selection) return
      const row = data?.openIssues.find(item => item.id === before.id)
      if (!response || !row || !data?.readyIssues || data.readyError || response.assignee !== row.assignee
        || !confirmsDate(before, action, response) || !confirmsDate(before, action, row)) {
        state.error = [t('dates.unknown'), failure, data?.readyError].filter(Boolean).join(' ')
        return
      }
      cancel()
      if (action.kind === 'undefer') {
        state.result = t(data.readyIssues.some(r => r.id === row.id) ? 'dates.ready' : 'dates.notReady')
      }
    } finally {
      if (project === generation && card === selection) state.busy = false
    }
  }
  return { state, cancel, edit, quickPick, save, submit }
}

export type DateControls = ReturnType<typeof useIssueDates>

/** Queue one verification per wake edge, even if it occurs inside a running poll. */
export function watchDeferredWake(path: Ref<string>, pending: Ref<boolean>, busy: Ref<boolean>, request: () => void) {
  let queued = false
  watch(path, () => { queued = false }, { flush: 'sync' })
  watch(pending, value => { queued = value }, { flush: 'sync' })
  watch([pending, busy], async () => {
    if (!queued || busy.value) return
    // isSyncing clears in the poll's finally, before the scheduler releases its gate.
    await nextTick()
    if (!queued || busy.value) return
    queued = false
    request()
  })
}
