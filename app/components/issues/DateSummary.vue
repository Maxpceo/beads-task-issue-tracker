<script setup lang="ts">
import type { Issue } from '~/types/issue'
import { useOwnerDisplay } from '~/composables/useOwnerDisplay'
import { isOverdue, localDate } from '~/utils/issue-dates'
const props = defineProps<{ issue: Pick<Issue, 'status' | 'dueAt' | 'deferUntil'> }>()
const { now } = useOwnerDisplay()
const { locale } = useI18n()
const overdue = computed(() => isOverdue(props.issue, now.value))
</script>

<template>
  <div class="text-xs text-muted-foreground">
    <div v-if="issue.dueAt !== null" :class="{ 'text-destructive': overdue }">
      {{ $t(overdue ? 'dates.overdue' : 'dates.due') }} · {{ localDate(issue.dueAt, locale) ?? $t('dates.unavailable') }}
    </div>
    <div v-if="issue.status === 'deferred' || issue.deferUntil">
      {{ $t('dates.defer') }} · {{ issue.deferUntil === null ? $t('dates.indefinite') : localDate(issue.deferUntil, locale) ?? $t('dates.unavailable') }}
    </div>
  </div>
</template>
