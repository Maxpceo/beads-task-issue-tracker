<script setup lang="ts">
import { AlarmClock, CalendarClock, ClockAlert } from 'lucide-vue-next'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { useOwnerDisplay } from '~/composables/useOwnerDisplay'
import type { DateControls } from '~/composables/useIssueDates'
import type { Issue } from '~/types/issue'
import { dateWarnings, isOverdue, localDate, localZone } from '~/utils/issue-dates'

const props = defineProps<{ issue: Issue; controls: DateControls; readonly?: boolean }>()
const { state, cancel, edit, quickPick, submit, save } = props.controls
const { locale, t } = useI18n()
const { now } = useOwnerDisplay()
const overdue = computed(() => isOverdue(props.issue, now.value))
const deferred = computed(() => props.issue.status === 'deferred' || Boolean(props.issue.deferUntil))
const warnings = computed(() => state.pending && dateWarnings(props.issue, state.pending))
const fields = ['due', 'defer'] as const
const dates = computed(() => ({
  due: localDate(props.issue.dueAt, locale.value, now.value, t),
  defer: localDate(props.issue.deferUntil, locale.value, now.value, t),
}))
const values = computed(() => ({
  due: props.issue.dueAt === null ? t('dates.none') : dates.value.due?.short,
  defer: props.issue.deferUntil === null ? t(props.issue.status === 'deferred' ? 'dates.indefinite' : 'dates.active')
    : dates.value.defer?.short,
}))
</script>

<template>
  <section class="space-y-2 text-xs [overflow-wrap:anywhere]" :aria-label="$t('dates.title')">
    <div class="flex flex-wrap justify-between gap-1 text-[10px] text-signal-neutral">
      <h4 class="font-semibold uppercase tracking-wide">{{ $t('dates.title') }}</h4>
      <span>{{ localZone(now) }}</span>
    </div>
    <div class="divide-y rounded border">
      <div v-for="field in fields" :key="field" class="flex flex-wrap items-center gap-2 px-3 py-2"
        :class="field === 'due' ? { 'bg-signal-overdue/10 text-signal-overdue': overdue } : { 'bg-signal-return/10 text-signal-return': deferred }">
        <div class="flex min-w-0 flex-1 basis-32 items-center gap-2.5">
          <component :is="field === 'defer' ? AlarmClock : overdue ? ClockAlert : CalendarClock"
            class="size-4 shrink-0" :class="{ 'text-signal-neutral': field === 'due' ? !overdue : !deferred }" aria-hidden="true" />
          <div>
            <span class="block text-[11px] text-signal-neutral">{{ $t(`dates.${field}`) }}</span>
            <strong class="text-xs font-semibold">
              <span v-if="field === 'due' && overdue">{{ $t('dates.overdue') }} · </span>
              <time v-if="dates[field]" :title="dates[field].full" :aria-label="dates[field].full">{{ dates[field].short }}</time>
              <template v-else>{{ values[field] ?? $t('dates.unavailable') }}</template>
            </strong>
          </div>
        </div>
        <template v-if="!readonly && !state.field && !state.pending && values.due && values.defer">
          <Button size="sm" variant="outline" class="h-7 text-xs text-foreground"
            :aria-label="field === 'due' ? $t('dates.changeDue') : undefined" :disabled="state.busy" @click="edit(field)">{{ $t(field === 'due' ? 'dates.change' : 'dates.changeDefer') }}</Button>
          <Button v-if="field === 'defer' && issue.status === 'deferred'" size="sm" class="h-7 text-xs" :disabled="state.busy" @click="submit({ kind: 'undefer' })">{{ $t('dates.return') }}</Button>
        </template>
      </div>
    </div>
    <form v-if="state.field && !readonly && !state.pending" class="space-y-2" @submit.prevent="save">
      <label class="block">{{ $t(`dates.${state.field}`) }}
        <Input v-model="state.input" type="datetime-local" :disabled="state.busy" />
      </label>
      <div class="flex flex-wrap gap-1">
        <Button v-for="hours in [1, 24]" :key="hours" type="button" size="sm" variant="outline" class="h-7 text-xs" :disabled="state.busy" @click="quickPick(hours)">{{ $t('dates.hours', { hours }) }}</Button>
        <Button type="submit" size="sm" class="h-7 text-xs" :disabled="state.busy">{{ $t('common.save') }}</Button>
        <Button v-if="state.field === 'defer' || issue.dueAt" type="button" size="sm" variant="outline" class="h-7 text-xs" :disabled="state.busy" @click="submit({ kind: state.field === 'due' ? 'clearDue' : 'indefinite' })">{{ $t(state.field === 'due' ? 'dates.clear' : 'dates.indefinite') }}</Button>
      </div>
    </form>
    <div v-if="state.pending && !readonly" role="alert" class="space-y-2">
      <p v-if="warnings?.claim">{{ $t('dates.claim') }}</p>
      <p v-if="warnings?.conflict">{{ $t('dates.conflict') }}</p>
      <Button size="sm" class="h-7 text-xs" @click="submit(state.pending)">{{ $t('common.confirm') }}</Button>
    </div>
    <Button v-if="state.field || state.pending" size="sm" variant="outline" class="h-7 text-xs" :disabled="state.busy" @click="cancel">{{ $t('common.cancel') }}</Button>
    <p v-if="state.error" role="alert" class="text-destructive">{{ state.error }}</p>
    <p v-if="state.result" role="status">{{ state.result }}</p>
  </section>
</template>
