<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRightLeft, MessageSquare, Pencil, Plus, RotateCw, Tag, UserCheck } from 'lucide-vue-next'
import type { Issue } from '~/types/issue'
import type { useIssueHistory } from '~/composables/useIssueHistory'
import { ownerLabels } from '~/utils/owners'
import { Button } from '~/components/ui/button'
import { CopyableId } from '~/components/ui/copyable-id'

const props = defineProps<{ issue: Issue; controls: ReturnType<typeof useIssueHistory> }>()
const { state, open } = props.controls
const { t, te, locale } = useI18n()
const tabs = ['card', 'history', 'assignments'] as const
const current = computed(() => props.issue.assignee?.trim() ? props.issue.assignee : undefined)
const incompleteVersions = computed(() => {
  if (!state.assignments) return false
  const latest = state.assignments.periods[0]
  const recorded = latest?.end === undefined ? latest?.name : undefined
  return state.assignments.partial || recorded !== current.value
})
const labels = computed(() => ownerLabels([
  current.value ?? '', ...state.assignments?.periods.map(p => p.name) ?? [],
  ...state.feed?.entries.map(e => e.actor ?? '') ?? [],
]))
const date = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'medium' }))
const when = (time: number | null) => time === null ? t('history.unknown') : date.value.format(time)
const fieldName = (key: string) => {
  if (key === 'notes') return t('details.sections.workingNotes')
  if (key === 'metadata') return t('details.sections.metadata')
  return ['priority', 'assignee', 'title', 'description', 'status', 'labels'].includes(key) ? t(`details.form.${key}`) : key
}
const eventName = (type: string) => /^[a-z_]+$/.test(type) && te(`history.types.${type}`) ? t(`history.types.${type}`) : type
function display(value: unknown) {
  if (value === undefined) return t('history.unknown')
  if (value === null || value === '') return t('history.cleared')
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}
</script>

<template>
  <div class="mx-4 mt-2 grid grid-cols-3 border-b">
    <Button
      v-for="tab in tabs" :key="tab" variant="ghost" size="sm" :aria-pressed="state.tab === tab"
      class="h-auto min-h-9 min-w-0 rounded-none border-b-2 border-transparent whitespace-normal text-xs [overflow-wrap:anywhere] focus:ring-2 focus:ring-ring"
      :class="state.tab === tab ? 'border-b-primary font-bold text-foreground' : 'text-foreground/85'"
      @click="state.tab !== tab && open(tab)"
    >{{ $t(`history.${tab}`) }}</Button>
  </div>
  <section v-if="state.tab !== 'card'" :key="state.tab" class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs text-foreground [overflow-wrap:anywhere]" :aria-label="$t(`history.${state.tab}`)">
    <div class="flex flex-wrap justify-between gap-2 rounded border p-3">
      <div>
        <p class="text-foreground/85">{{ $t('history.current') }}</p>
        <CopyableId v-if="current" :value="current" :display-value="labels.get(current)" class="text-xs text-foreground!" />
        <span v-else>{{ $t('details.empty.unassigned') }}</span>
      </div>
      <div v-if="state.assignments?.periods.length && !incompleteVersions" class="text-end">
        <p>{{ $t('history.people', { count: state.assignments.unique }) }}</p>
        <p>{{ $t('history.periods', { count: state.assignments.periods.length }) }}</p>
      </div>
    </div>
    <p v-if="state.loading" role="status">{{ $t('history.loading') }}</p>
    <p v-for="error in state.errors" :key="error.source" role="alert" class="text-destructive">
      {{ $t(`history.${error.source}`) }}: {{ error.message }}
    </p>
    <p v-if="incompleteVersions || state.feed?.partial" role="status">{{ $t('history.partial') }}</p>
    <Button v-if="state.errors.length || incompleteVersions || state.feed?.partial" size="sm" variant="outline" @click="open(state.tab)">{{ $t('history.retry') }}</Button>
    <template v-if="state.tab === 'assignments' && state.assignments">
      <p v-if="!state.assignments.periods.length && !state.assignments.partial">{{ $t('history.noAssignments') }}</p>
      <div v-for="(period, index) in state.assignments.periods" :key="index" class="space-y-1 border-s-2 ps-3">
        <CopyableId :value="period.name" :display-value="labels.get(period.name)" class="text-xs text-foreground!" />
        <p class="text-foreground/85">{{ when(period.start) }} → {{ period.end === undefined ? $t('history.latest') : when(period.end) }}</p>
      </div>
    </template>
    <template v-if="state.feed">
      <p v-if="state.feed.entries.length" class="text-foreground/85">{{ $t('history.order') }}</p>
      <p v-else-if="!state.feed.partial && !state.errors.some(e => e.source !== 'versions')">{{ $t('history.empty') }}</p>
      <article v-for="(entry, index) in state.feed.entries" :key="index" class="relative ms-2 space-y-1 border-s ps-5">
        <span class="absolute -start-3 grid size-6 place-items-center rounded-full bg-muted">
          <MessageSquare v-if="entry.type === 'comment'" class="size-3" />
          <ArrowRightLeft v-else-if="entry.changes.some(c => c.field === 'assignee')" class="size-3" />
          <RotateCw v-else-if="entry.type === 'lease_rearmed'" class="size-3" />
          <UserCheck v-else-if="entry.type === 'claimed'" class="size-3" />
          <Tag v-else-if="entry.type === 'label_added' || entry.type === 'label_removed' || entry.changes.some(c => c.field === 'labels')" class="size-3" />
          <Plus v-else-if="entry.type === 'created'" class="size-3" />
          <Pencil v-else class="size-3" />
        </span>
        <div class="flex flex-wrap justify-between gap-x-2">
          <strong>{{ entry.changes.map(c => fieldName(c.field)).join(' · ') || eventName(entry.type) }}</strong>
          <span class="text-foreground/85">{{ when(entry.time) }}</span>
        </div>
        <div class="flex flex-wrap items-center gap-1 text-foreground/85">
          {{ $t('history.author') }}:
          <CopyableId v-if="entry.actor" :value="entry.actor" :display-value="labels.get(entry.actor)" class="text-foreground!" />
          <span v-else>{{ $t('history.unknown') }}</span>
        </div>
        <p v-if="entry.note" class="whitespace-pre-wrap">{{ entry.note }}</p>
        <details v-if="entry.changes.length">
          <summary class="cursor-pointer text-foreground underline underline-offset-2 focus-visible:ring-2">{{ $t('history.changes') }} · {{ entry.changes.length }}</summary>
          <div v-for="change in entry.changes" :key="change.field" class="mt-2 rounded border">
            <p v-if="change.field" class="px-2 py-1 font-semibold">{{ fieldName(change.field) }}</p>
            <p class="whitespace-pre-wrap bg-red-500/10 p-2"><b>{{ $t('history.before') }}: </b>{{ display(change.before) }}</p>
            <p class="whitespace-pre-wrap bg-emerald-500/10 p-2"><b>{{ $t('history.after') }}: </b>{{ display(change.after) }}</p>
          </div>
        </details>
      </article>
    </template>
  </section>
</template>
