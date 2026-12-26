<script setup lang="ts">
import { AlarmClock, CalendarDays, ClockAlert } from 'lucide-vue-next'
import type { Issue } from '~/types/issue'
import { useOwnerDisplay } from '~/composables/useOwnerDisplay'
import { isOverdue, localDate } from '~/utils/issue-dates'
const props = defineProps<{ issue: Pick<Issue, 'status' | 'dueAt' | 'deferUntil'> }>()
const { now } = useOwnerDisplay()
const { locale } = useI18n()
const overdue = computed(() => isOverdue(props.issue, now.value))
</script>

<template>
  <div class="text-xs text-signal-neutral">
    <div class="flex items-center gap-1" v-if="issue.dueAt !== null" :class="{ 'text-signal-overdue': overdue }">
      <component :is="overdue ? ClockAlert : CalendarDays" aria-hidden="true" class="size-3 shrink-0" />
      {{ $t(overdue ? 'dates.overdue' : 'dates.due') }} · {{ localDate(issue.dueAt, locale) ?? $t('dates.unavailable') }}
    </div>
    <div class="flex items-center gap-1 text-signal-return" v-if="issue.status === 'deferred' || issue.deferUntil">
      <AlarmClock aria-hidden="true" class="size-3 shrink-0" />
      {{ $t('dates.defer') }} · {{ issue.deferUntil === null ? $t('dates.indefinite') : localDate(issue.deferUntil, locale) ?? $t('dates.unavailable') }}
    </div>
  </div>
</template>
