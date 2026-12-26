<script setup lang="ts">
import { Ellipsis, Plus, RefreshCw } from 'lucide-vue-next'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import GateIcon from '~/components/issues/GateIcon.vue'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { useNow } from '@vueuse/core'
import type { Gate, Issue } from '~/types/issue'
import type { GateControls } from '~/composables/useGates'
const props = defineProps<{ issue: Issue; controls: GateControls; readonly?: boolean }>()
const { state, act, cancel } = props.controls
const kinds = ['human', 'timer', 'gh:run', 'gh:pr', 'bead']
const { t, locale } = useI18n()
function gateTitle(kind: Gate['kind']) {
  switch (kind) {
    case 'human': return t('gates.humanTitle')
    case 'timer': return t('gates.timer')
    case 'gh:pr': return t('gates.pullRequest')
    case 'gh:run': return t('gates.workflowRun')
    case 'bead': return t('gates.linkedIssue')
    default: return kind || t('gates.noData')
  }
}
const { now, resume, pause } = useNow({ interval: 1000, controls: true })
watchEffect(() => {
  const pending = props.issue.gates?.some(g => g.kind === 'timer' && g.status === 'open'
    && (timerEnd(g) ?? 0) > now.value.getTime())
  if (pending) resume()
  else pause()
})
function timerEnd(gate: Gate) {
  const end = Date.parse(gate.createdAt || '') + Number(gate.timeoutNs) / 1e6
  return gate.timeoutNs && Number.isFinite(end) ? end : null
}
function gateTone(gate: Gate) {
  if (props.issue.gatesStale) return 'text-signal-attention'
  if (gate.status === 'closed') return 'text-signal-free'
  if (gate.status !== 'open') return ''
  if (gate.kind === 'human') return 'text-signal-attention'
  if (gate.kind === 'timer' && (timerEnd(gate) ?? Infinity) <= now.value.getTime()) return 'text-signal-attention'
  return gate.kind === 'gh:pr' || gate.kind === 'gh:run' ? 'text-signal-active' : ''
}
function timerText(gate: Gate) {
  const end = timerEnd(gate)
  if (end === null) return t('gates.noData')
  const date = new Date(end).toLocaleString(locale.value)
  return gate.status === 'open' && end <= now.value.getTime() ? t('gates.expired', { date }) : date
}
const editing = computed(() => state.adding || state.decision || state.check?.summary.dry_run)
// An incomplete read must never look like a confirmed absence of gates.
const empty = computed(() => !props.issue.gatesStale && props.issue.gates?.length === 0)
</script>

<template>
  <section class="space-y-2 text-xs [overflow-wrap:anywhere]" :aria-label="$t('gates.title')">
    <div class="flex flex-wrap items-center justify-between gap-1">
      <h4 class="text-[10px] font-medium uppercase tracking-wide text-signal-neutral">{{ $t('gates.title') }}</h4>
      <div v-if="!editing" class="ml-auto flex items-center gap-1">
        <Button v-if="!readonly" size="sm" class="h-7 text-xs" variant="outline" :disabled="state.busy" @click="cancel(); state.adding = true">
          <Plus class="size-3.5" aria-hidden="true" />{{ $t('gates.add') }}
        </Button>
        <DropdownMenu v-if="empty" :modal="false">
          <DropdownMenuTrigger as-child>
            <Button size="icon-sm" class="size-7" variant="ghost" :aria-label="$t('gates.actions')" :title="$t('gates.actions')" :disabled="state.busy">
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-64 max-w-[90vw]">
            <DropdownMenuItem class="text-xs" @select="act('refresh')">
              <RefreshCw class="size-3.5" aria-hidden="true" />{{ $t('gates.refresh') }}
            </DropdownMenuItem>
            <DropdownMenuItem v-if="!readonly" class="flex-col items-start gap-1 text-xs" @select="act('preview')">
              <span class="font-medium">{{ $t('gates.preview') }}</span>
              <span class="text-[11px] text-signal-neutral">{{ $t('gates.scope') }}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
    <div v-if="!empty" class="flex flex-wrap items-center justify-between text-signal-neutral">
      <span>{{ !issue.gatesStale && issue.gates?.every(g => g.status === 'open' || g.status === 'closed') ? $t('gates.count', { open: issue.gates.filter(g => g.status === 'open').length, total: issue.gates.length }) : $t('gates.noData') }}</span>
      <Button size="sm" variant="ghost" class="h-7 px-1 text-xs" :disabled="state.busy || state.check?.summary.dry_run" @click="act('refresh')"><RefreshCw class="size-3.5" aria-hidden="true" />{{ $t('gates.refresh') }}</Button>
    </div>
    <form v-if="state.adding" class="space-y-2" @submit.prevent="act('create')">
      <select v-model="state.kind" :aria-label="$t('gates.kind')" class="w-full rounded border bg-background p-2 focus-visible:ring-2" :disabled="state.busy" @change="state.value = ''">
        <option v-for="kind in kinds" :key="kind">{{ kind }}</option>
      </select>
      <label class="block">{{ $t(state.kind === 'timer' ? 'gates.seconds' : state.kind === 'human' ? 'gates.reason' : 'gates.target') }}
        <Input v-model="state.value" :disabled="state.busy" />
      </label>
      <Button type="submit" size="sm" class="h-7 text-xs" :disabled="state.busy">{{ $t('gates.create') }}</Button>
    </form>
    <article v-for="gate in issue.gates" :key="gate.id" class="space-y-1 rounded border py-2 pl-7 pr-2"
      :class="{ 'bg-signal-attention/10': gate.kind === 'human' && gate.status === 'open' && !issue.gatesStale }">
      <p v-if="issue.gatesStale" class="font-medium text-signal-attention">{{ $t('gates.unverified') }}</p>
      <strong class="-ml-5 inline-flex items-center gap-1.5 align-middle" :class="gateTone(gate)">
        <GateIcon :kind="gate.kind" class="size-3.5 shrink-0" />{{ gateTitle(gate.kind) }}
      </strong>
      <span v-if="gate.kind === 'timer'"> · {{ timerText(gate) }}</span>
      <span v-else-if="gate.kind !== 'human'"> · {{ gate.target || $t('gates.noData') }}</span>
      <p class="whitespace-pre-wrap">{{ gate.description || $t('gates.noData') }}</p>
      <p v-if="gate.closeReason" class="whitespace-pre-wrap">{{ $t('gates.closeReason') }}: {{ gate.closeReason }}</p>
      <p class="text-[11px] text-signal-neutral">{{ gate.id }} · <template v-if="gate.kind">{{ gate.kind }} · </template>{{ gate.status || $t('gates.noData') }}</p>
      <Button v-if="!readonly && !editing && gate.status === 'open' && gate.kind && kinds.includes(gate.kind)" size="sm" class="h-7 text-xs" :variant="gate.kind === 'human' ? 'default' : 'link'" :disabled="state.busy" @click="cancel(); state.decision = gate">
        {{ $t(gate.kind === 'human' ? 'gates.approve' : 'gates.override') }}
      </Button>
    </article>
    <div v-if="state.decision" class="space-y-2 rounded border p-2">
      <p>{{ $t(state.decision.kind === 'human' ? 'gates.confirmHuman' : 'gates.warning', { id: state.decision.id }) }}</p>
      <label v-if="state.decision.kind !== 'human'" class="block">{{ $t('gates.reason') }}<Input v-model="state.reason" :disabled="state.busy" /></label>
      <Button size="sm" class="h-7 text-xs" :disabled="state.busy" @click="act('resolve')">{{ $t('gates.confirm') }}</Button>
    </div>
    <template v-if="!readonly && !state.adding && !state.decision">
      <p v-if="!empty || state.check" class="text-[11px] text-signal-neutral">{{ $t('gates.scope') }}</p>
      <Button v-if="!empty && !editing" size="sm" variant="outline" class="h-auto w-full whitespace-normal py-1.5 text-xs" :disabled="state.busy" @click="act('preview')">{{ $t('gates.preview') }}</Button>
      <div v-if="state.check" class="space-y-2" role="status">
        <p>{{ $t(state.check.summary.dry_run ? 'gates.dry' : 'gates.checked', { ...state.check.summary }) }}</p>
        <p class="whitespace-pre-wrap">{{ state.check.details }}</p>
        <p v-if="state.check.summary.errors || state.check.diagnostics" class="whitespace-pre-wrap text-destructive">{{ $t('gates.errors', { count: state.check.summary.errors }) }} {{ state.check.diagnostics }}</p>
        <template v-if="state.check.summary.dry_run">
          <p>{{ $t('gates.recheck') }}</p>
          <Button size="sm" class="h-7 text-xs" :disabled="state.busy" @click="act('apply')">{{ $t('gates.apply') }}</Button>
        </template>
      </div>
    </template>
    <Button v-if="editing" size="sm" class="h-7 text-xs" variant="outline" :disabled="state.busy" @click="cancel">{{ $t('gates.cancel') }}</Button>
    <p v-if="state.result" role="status">{{ state.result }}</p>
    <p v-if="state.error" role="alert" class="text-destructive">{{ state.error }}</p>
  </section>
</template>

<style scoped>
section :deep(:focus-visible) {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
</style>
