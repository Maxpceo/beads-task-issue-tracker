<script setup lang="ts">
import type { Issue } from '~/types/issue'
import { Hourglass } from 'lucide-vue-next'
const props = defineProps<{ issue: Pick<Issue, 'gates' | 'gatesStale'> }>()
const { t } = useI18n()
const waits = computed(() => props.issue.gates?.filter(g => g.status !== 'closed').map(g => {
  const kind = g.kind === 'human' || g.kind === 'timer' ? t(`gates.${g.kind}`) : g.kind || t('gates.noData')
  return [kind, g.target, g.status !== 'open' && (g.status || '?')].filter(Boolean).join(' ')
}).join(' · '))
const summary = computed(() => waits.value && props.issue.gatesStale ? `${t('gates.unverified')} · ${waits.value}` : waits.value)
</script>

<template>
  <span v-if="summary" class="flex items-center gap-1 text-[11px] font-medium text-amber-800 dark:text-amber-300" :title="summary">
    <Hourglass class="size-3 shrink-0" /><span class="truncate">{{ summary }}</span>
  </span>
</template>
