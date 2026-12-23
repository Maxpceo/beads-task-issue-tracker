<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { useOwnerDisplay } from '~/composables/useOwnerDisplay'
import type { DateControls } from '~/composables/useIssueDates'
import type { Issue } from '~/types/issue'
import { dateWarnings, isOverdue, localDate } from '~/utils/issue-dates'

const props = defineProps<{ issue: Issue; controls: DateControls; readonly?: boolean }>()
const { state, cancel, edit, quickPick, submit, save } = props.controls
const { locale, t } = useI18n()
const { now } = useOwnerDisplay()
const warnings = computed(() => state.pending && dateWarnings(props.issue, state.pending))
const fields = ['due', 'defer'] as const
const values = computed(() => ({
  due: props.issue.dueAt === null ? t('dates.none') : localDate(props.issue.dueAt, locale.value),
  defer: props.issue.deferUntil === null ? t(props.issue.status === 'deferred' ? 'dates.indefinite' : 'dates.active')
    : localDate(props.issue.deferUntil, locale.value),
}))
</script>

<template>
  <section class="space-y-2 text-xs [overflow-wrap:anywhere]" :aria-label="$t('dates.title')">
    <h4 class="font-semibold uppercase text-muted-foreground">{{ $t('dates.title') }} · {{ Intl.DateTimeFormat().resolvedOptions().timeZone }}</h4>
    <div class="divide-y rounded border">
      <div v-for="field in fields" :key="field" class="flex flex-wrap items-center justify-between gap-1 p-2">
        <div>
          <span class="block text-muted-foreground">{{ $t(`dates.${field}`) }}</span>
          <strong v-if="field === 'due' && isOverdue(issue, now)" class="text-destructive">{{ $t('dates.overdue') }} · </strong>
          {{ values[field] ?? $t('dates.unavailable') }}
        </div>
        <template v-if="!readonly && !state.field && !state.pending && values.due && values.defer">
          <Button size="sm" variant="outline" :disabled="state.busy" @click="edit(field)">{{ $t(field === 'due' ? 'dates.changeDue' : 'dates.changeDefer') }}</Button>
          <Button v-if="field === 'defer' && issue.status === 'deferred'" size="sm" :disabled="state.busy" @click="submit({ kind: 'undefer' })">{{ $t('dates.return') }}</Button>
        </template>
      </div>
    </div>
    <form v-if="state.field && !readonly && !state.pending" class="space-y-2" @submit.prevent="save">
      <label class="block">{{ $t(`dates.${state.field}`) }}
        <Input v-model="state.input" type="datetime-local" :disabled="state.busy" />
      </label>
      <div class="flex flex-wrap gap-1">
        <Button v-for="hours in [1, 24]" :key="hours" type="button" size="sm" variant="outline" :disabled="state.busy" @click="quickPick(hours)">{{ $t('dates.hours', { hours }) }}</Button>
        <Button type="submit" size="sm" :disabled="state.busy">{{ $t('common.save') }}</Button>
        <Button v-if="state.field === 'defer' || issue.dueAt" type="button" size="sm" variant="outline" :disabled="state.busy" @click="submit({ kind: state.field === 'due' ? 'clearDue' : 'indefinite' })">{{ $t(state.field === 'due' ? 'dates.clear' : 'dates.indefinite') }}</Button>
      </div>
    </form>
    <div v-if="state.pending && !readonly" role="alert" class="space-y-2">
      <p v-if="warnings?.claim">{{ $t('dates.claim') }}</p>
      <p v-if="warnings?.conflict">{{ $t('dates.conflict') }}</p>
      <Button size="sm" @click="submit(state.pending)">{{ $t('common.confirm') }}</Button>
    </div>
    <Button v-if="state.field || state.pending" size="sm" variant="outline" :disabled="state.busy" @click="cancel">{{ $t('common.cancel') }}</Button>
    <p v-if="state.error" role="alert" class="text-destructive">{{ state.error }}</p>
    <p v-if="state.result" role="status">{{ state.result }}</p>
  </section>
</template>
