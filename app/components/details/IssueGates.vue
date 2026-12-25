<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { useNow } from '@vueuse/core'
import type { Gate, Issue } from '~/types/issue'
import type { GateControls } from '~/composables/useGates'
const props = defineProps<{ issue: Issue; controls: GateControls; readonly?: boolean }>()
const { state, act, cancel } = props.controls
const kinds = ['human', 'timer', 'gh:run', 'gh:pr', 'bead']
const { t, locale } = useI18n()
const { now, resume, pause } = useNow({ interval: 1000, controls: true })
watchEffect(() => {
  const pending = props.issue.gates?.some(g => g.kind === 'timer' && g.status === 'open'
    && Date.parse(g.createdAt || '') + Number(g.timeoutNs) / 1e6 > now.value.getTime())
  if (pending) resume()
  else pause()
})
function timerText(gate: Gate) {
  const end = Date.parse(gate.createdAt || '') + Number(gate.timeoutNs) / 1e6
  if (!gate.timeoutNs || !Number.isFinite(end)) return t('gates.noData')
  const date = new Date(end).toLocaleString(locale.value)
  return gate.status === 'open' && end <= now.value.getTime() ? t('gates.expired', { date }) : date
}
const editing = computed(() => state.adding || state.decision || state.check?.summary.dry_run)
</script>

<template>
  <section class="space-y-2 text-xs [overflow-wrap:anywhere]" :aria-label="$t('gates.title')">
    <div class="flex flex-wrap items-center justify-between gap-1">
      <h4 class="font-semibold uppercase text-muted-foreground">{{ $t('gates.title') }}</h4>
      <Button v-if="!readonly && !editing" size="sm" variant="outline" :disabled="state.busy" @click="cancel(); state.adding = true">+ {{ $t('gates.add') }}</Button>
    </div>
    <div class="flex flex-wrap items-center justify-between text-muted-foreground">
      <span>{{ !issue.gatesStale && issue.gates?.every(g => g.status === 'open' || g.status === 'closed') ? $t('gates.count', { open: issue.gates.filter(g => g.status === 'open').length, total: issue.gates.length }) : $t('gates.noData') }}</span>
      <Button size="sm" variant="ghost" :disabled="state.busy || state.check?.summary.dry_run" @click="act('refresh')">{{ $t('gates.refresh') }}</Button>
    </div>
    <form v-if="state.adding" class="space-y-2" @submit.prevent="act('create')">
      <select v-model="state.kind" :aria-label="$t('gates.kind')" class="w-full rounded border bg-background p-2 focus-visible:ring-2" :disabled="state.busy" @change="state.value = ''">
        <option v-for="kind in kinds" :key="kind">{{ kind }}</option>
      </select>
      <label class="block">{{ $t(state.kind === 'timer' ? 'gates.seconds' : state.kind === 'human' ? 'gates.reason' : 'gates.target') }}
        <Input v-model="state.value" :disabled="state.busy" />
      </label>
      <Button type="submit" size="sm" :disabled="state.busy">{{ $t('gates.create') }}</Button>
    </form>
    <article v-for="gate in issue.gates" :key="gate.id" class="space-y-1 rounded border p-2">
      <p v-if="issue.gatesStale" class="font-medium text-amber-800 dark:text-amber-300">{{ $t('gates.unverified') }}</p>
      <strong>{{ gate.kind || $t('gates.noData') }}</strong>
      <span v-if="gate.kind === 'timer'"> · {{ timerText(gate) }}</span>
      <span v-else-if="gate.kind !== 'human'"> · {{ gate.target || $t('gates.noData') }}</span>
      <p class="whitespace-pre-wrap">{{ gate.description || $t('gates.noData') }}</p>
      <p v-if="gate.closeReason" class="whitespace-pre-wrap">{{ $t('gates.closeReason') }}: {{ gate.closeReason }}</p>
      <p class="text-muted-foreground">{{ gate.id }} · {{ gate.status || $t('gates.noData') }}</p>
      <Button v-if="!readonly && !editing && gate.status === 'open' && gate.kind && kinds.includes(gate.kind)" size="sm" :variant="gate.kind === 'human' ? 'default' : 'link'" :disabled="state.busy" @click="cancel(); state.decision = gate">
        {{ $t(gate.kind === 'human' ? 'gates.approve' : 'gates.override') }}
      </Button>
    </article>
    <div v-if="state.decision" class="space-y-2 rounded border p-2">
      <p>{{ $t(state.decision.kind === 'human' ? 'gates.confirmHuman' : 'gates.warning', { id: state.decision.id }) }}</p>
      <label v-if="state.decision.kind !== 'human'" class="block">{{ $t('gates.reason') }}<Input v-model="state.reason" :disabled="state.busy" /></label>
      <Button size="sm" :disabled="state.busy" @click="act('resolve')">{{ $t('gates.confirm') }}</Button>
    </div>
    <template v-if="!readonly && !state.adding && !state.decision">
      <p class="text-muted-foreground">{{ $t('gates.scope') }}</p>
      <Button v-if="!editing" size="sm" variant="outline" class="h-auto w-full whitespace-normal py-2" :disabled="state.busy" @click="act('preview')">{{ $t('gates.preview') }}</Button>
      <div v-if="state.check" class="space-y-2" role="status">
        <p>{{ $t(state.check.summary.dry_run ? 'gates.dry' : 'gates.checked', { ...state.check.summary }) }}</p>
        <p class="whitespace-pre-wrap">{{ state.check.details }}</p>
        <p v-if="state.check.summary.errors || state.check.diagnostics" class="whitespace-pre-wrap text-destructive">{{ $t('gates.errors', { count: state.check.summary.errors }) }} {{ state.check.diagnostics }}</p>
        <template v-if="state.check.summary.dry_run">
          <p>{{ $t('gates.recheck') }}</p>
          <Button size="sm" :disabled="state.busy" @click="act('apply')">{{ $t('gates.apply') }}</Button>
        </template>
      </div>
    </template>
    <Button v-if="editing" size="sm" variant="outline" :disabled="state.busy" @click="cancel">{{ $t('gates.cancel') }}</Button>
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
