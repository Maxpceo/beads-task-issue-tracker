<script setup lang="ts">
import type { Issue } from '~/types/issue'
import GateIcon from './GateIcon.vue'
const props = defineProps<{ issue: Pick<Issue, 'gates' | 'gatesStale'> }>()
const { t } = useI18n()
const pending = computed(() => {
  const gates = props.issue.gates?.filter(g => g.status !== 'closed') ?? []
  const approval = gates.findIndex(g => g.kind === 'human' && g.status === 'open')
  if (approval > 0) gates.unshift(...gates.splice(approval, 1))
  return gates
})
const first = computed(() => pending.value[0])
const tone = computed(() => {
  if (props.issue.gatesStale || (first.value?.kind === 'human' && first.value.status === 'open')) return 'text-signal-attention'
  return pending.value.some(g => g.status === 'open' && (g.kind === 'gh:pr' || g.kind === 'gh:run'))
    ? 'text-signal-active' : 'text-signal-neutral'
})
const waits = computed(() => pending.value.map(g => {
  const kind = g.kind === 'human' || g.kind === 'timer' ? t(`gates.${g.kind}`) : g.kind || t('gates.noData')
  return [kind, g.target, g.status !== 'open' && (g.status || '?')].filter(Boolean).join(' ')
}))
const primary = computed(() => {
  const wait = waits.value[0]
  return wait && props.issue.gatesStale ? `${t('gates.unverified')} · ${wait}` : wait
})
const others = computed(() => waits.value.slice(1).join(' · '))
const summary = computed(() => [primary.value, others.value].filter(Boolean).join(' · '))
</script>

<template>
  <span v-if="summary" class="flex items-center gap-1 text-[11px] font-medium" :class="tone" :title="summary">
    <GateIcon :kind="first?.kind" class="size-3 shrink-0" />
    <span class="truncate">{{ primary }}</span>
    <span v-if="others" class="sr-only"> · {{ others }}</span>
    <span v-if="pending.length > 1" aria-hidden="true" class="shrink-0 rounded border px-1">+{{ pending.length - 1 }}</span>
  </span>
</template>
