<script setup lang="ts">
import { AlarmClock, CalendarDays, ClockAlert } from 'lucide-vue-next'
import type { Issue } from '~/types/issue'
import { useOwnerDisplay } from '~/composables/useOwnerDisplay'
import { isOverdue, localDate } from '~/utils/issue-dates'
const props = defineProps<{ issue: Pick<Issue, 'status' | 'dueAt' | 'deferUntil'> }>()
const { now } = useOwnerDisplay()
const { locale, t } = useI18n()
const due = computed(() => localDate(props.issue.dueAt, locale.value, now.value, t))
const defer = computed(() => localDate(props.issue.deferUntil, locale.value, now.value, t))
const overdue = computed(() => isOverdue(props.issue, now.value))
</script>

<template>
  <div class="text-xs [overflow-wrap:anywhere] text-signal-neutral">
    <div class="flex flex-wrap items-center gap-1" v-if="issue.dueAt !== null" :class="{ 'text-signal-overdue': overdue }">
      <component :is="overdue ? ClockAlert : CalendarDays" aria-hidden="true" class="size-3 shrink-0" />
      <span :class="{ 'sr-only': !overdue }">{{ $t(overdue ? 'dates.overdue' : 'dates.due') }} · </span>
      <time v-if="due" :title="due.full" :aria-label="due.full">{{ due.short }}</time>
      <template v-else>{{ $t('dates.unavailable') }}</template>
    </div>
    <div class="flex flex-wrap items-center gap-1 text-signal-return" v-if="issue.status === 'deferred' || issue.deferUntil">
      <AlarmClock aria-hidden="true" class="size-3 shrink-0" />
      {{ $t('dates.defer') }} ·
      <time v-if="defer" :title="defer.full" :aria-label="defer.full">{{ defer.short }}</time>
      <template v-else>{{ $t(issue.deferUntil === null ? 'dates.indefinite' : 'dates.unavailable') }}</template>
    </div>
  </div>
</template>
