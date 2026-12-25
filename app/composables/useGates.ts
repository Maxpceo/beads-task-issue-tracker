import { reactive, watch, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { readySnapshot } from '~/composables/useDashboard'
import type { PollOptions } from '~/composables/useIssues'
import type { Gate, Issue } from '~/types/issue'
import { bdGateCheck, bdGateCreate, bdGateResolve, type GateCheck, type GateInput, type PollData } from '~/utils/bd-api'

function initialState() {
  return {
    busy: false, adding: false, kind: 'human' as GateInput['kind'], value: '',
    decision: null as Gate | null, reason: '', check: null as GateCheck | null,
    error: '', result: '',
  }
}

/** One interaction state for both layouts. A late write still requires a project read,
 * but its result must never appear on a different card or project generation. */
export function useGates(path: Ref<string>, selected: Ref<Issue | null>, issues: Ref<Issue[]>,
  poll: (options: PollOptions) => Promise<PollData | null>,
  updateReady: (data: Pick<PollData, 'readyIssues' | 'readyError'>) => void,
  show: (id: string, options: { preserveSelection: boolean }) => Promise<Issue | null>) {
  const { t } = useI18n()
  const state = reactive(initialState())
  let project = 0
  let selection = 0
  watch(path, () => { project++; Object.assign(state, initialState()) }, { flush: 'sync' })
  watch(() => selected.value?.id, () => { selection++; Object.assign(state, initialState()) }, { flush: 'sync' })

  function cancel() {
    if (!state.busy) Object.assign(state, initialState())
  }

  async function act(action: 'refresh' | 'preview' | 'apply' | 'create' | 'resolve') {
    const cwd = path.value
    const id = selected.value?.id
    const generation = project
    const card = selection
    const current = () => generation === project && card === selection
    if (!id || !cwd || cwd === '.' || state.busy) return
    const gate = state.decision
    const reason = state.reason.trim()
    const kind = state.kind
    const value = state.value.trim()
    const preview = state.check?.summary.dry_run ? state.check.scope : undefined
    if (action === 'apply' && !preview) return
    if (action === 'resolve' && (!gate?.kind || gate.status !== 'open' || (gate.kind !== 'human' && !reason))) {
      state.error = t('gates.invalid')
      return
    }
    if (action === 'create' && (!value || (kind === 'timer' && (!Number.isSafeInteger(+value) || +value <= 0))
      || (kind.startsWith('gh:') && !/^[1-9]\d*$/.test(value)) || (kind === 'bead' && (value === id || /\s/.test(value))))) {
      state.error = t('gates.invalid')
      return
    }
    state.busy = true
    state.error = state.result = ''
    state.check = null

    let created: string | undefined
    let failure = ''
    try {
      try {
        if (action === 'preview' || action === 'apply') {
          const response = action === 'preview' ? await bdGateCheck(cwd, id, 'preview')
            : await bdGateCheck(cwd, id, 'confirmed', preview)
          if (current()) state.check = response
        } else if (action === 'create') {
          const input: GateInput = kind === 'human' ? { kind, reason: value }
            : kind === 'timer' ? { kind, seconds: +value } : { kind, target: value }
          created = await bdGateCreate(cwd, id, input)
        } else if (action === 'resolve' && gate?.kind) {
          await bdGateResolve(cwd, id, gate.id, gate.kind, true, gate.kind === 'human' ? undefined : reason)
        }
      } catch (e) {
        failure = String(e)
        if (current()) state.error = failure
      }
      if (action === 'preview' || project !== generation) return
      const afterWrite = action !== 'refresh'
      const previousReady = readySnapshot()
      let superseded = false
      const data = await poll({ fresh: true, afterWrite, onSuperseded: () => { superseded = true } })
      if (generation !== project) return
      if (!superseded || (afterWrite && previousReady === readySnapshot())) {
        updateReady(data ?? { readyIssues: null, readyError: t('gates.unknown') })
      }
      if (!current()) return
      const detail = await show(id, { preserveSelection: true })
      if (!current()) return
      // Counts alone cannot identify a transition. Only corroborate explicit bd IDs
      // with actual closed rows, including gates created since the preview.
      if (action === 'apply' && state.check && data) {
        const reported = new Set(Array.from(state.check.details.matchAll(/^✓ (\S+): resolved - /gm), match => match[1]!))
        const human = new Set(issues.value.flatMap(row => row.gates?.filter(g => g.kind === 'human').map(g => g.id) ?? []))
        const closed = data.closedIssues.filter(row => row.type === 'gate' && row.status === 'closed'
          && reported.has(row.id) && !human.has(row.id)).map(row => row.id)
        if (closed.length) state.result = t('gates.closed', { ids: closed.join(', ') })
        if (reported.size !== state.check.summary.resolved || closed.length !== reported.size) state.error = t('gates.unknown')
      }
      const verified = data && data.readyIssues && !data.readyError && detail?.gates && !detail.gatesStale
        && ![...data.openIssues, ...data.closedIssues].some(row => row.listIncomplete)
      if (!verified || failure) {
        state.error = [t('gates.unknown'), failure, data?.readyError].filter(Boolean).join(' ')
        return
      }
      if (action === 'create') {
        const linked = detail.gates?.find(g => g.id === created && g.kind === kind && g.status === 'open')
        if (!linked || !(kind === 'human' ? linked.description?.includes(value)
          : kind === 'timer' ? linked.timeoutNs === +value * 1e9 : linked.target === value)) throw new Error()
        state.adding = false
        state.value = ''
        state.result = t('gates.created', { id: created })
      } else if (action === 'resolve') {
        if (!detail.gates?.some(g => g.id === gate?.id && g.status === 'closed')) throw new Error()
        state.result = t(gate?.kind === 'human' ? 'gates.approved' : 'gates.overridden', { id: gate?.id })
        state.decision = null
        state.reason = ''
      }
    } catch (e) {
      if (current()) state.error = [t('gates.unknown'), e instanceof Error ? e.message : String(e)].filter(Boolean).join(' ')
    } finally {
      if (current()) state.busy = false
    }
  }
  return { state, act, cancel }
}

export type GateControls = ReturnType<typeof useGates>
