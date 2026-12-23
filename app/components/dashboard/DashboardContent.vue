<script setup lang="ts">
import type { MergeSlot } from '~/utils/bd-api'
import type { groupOwners } from '~/utils/owners'
import { useOwnerDisplay } from '~/composables/useOwnerDisplay'
import type { Issue } from '~/types/issue'
import type { DashboardStats } from '~/types/issue'
import KpiCard from '~/components/dashboard/KpiCard.vue'
import StatusChart from '~/components/dashboard/StatusChart.vue'
import PriorityChart from '~/components/dashboard/PriorityChart.vue'
import QuickList from '~/components/dashboard/QuickList.vue'
import PinnedList from '~/components/dashboard/PinnedList.vue'
import OnboardingCard from '~/components/dashboard/OnboardingCard.vue'
import type { PinnedSortMode } from '~/composables/usePinnedIssues'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '~/components/ui/tooltip'

import type { KpiFilter } from '~/utils/issue-helpers'

const props = withDefaults(defineProps<{
  owners: ReturnType<typeof groupOwners>
  slot: MergeSlot | { state: 'loading' | 'error' }
  overdueCount: number
  overduePartial: boolean
  overdueOnly: boolean
  partial: boolean
  assignees: string[]
  stats: DashboardStats | null
  readyIssues: Issue[]
  readyError: string | null
  inProgressIssues: Issue[]
  blockedIssues: Issue[]
  pinnedIssues: Issue[]
  pinnedSortMode?: PinnedSortMode
  kpiGridCols?: 2 | 5
  activeKpiFilter: KpiFilter | null
  showOnboarding?: boolean
  hideKpis?: boolean
}>(), {
  kpiGridCols: 5,
  showOnboarding: false,
  hideKpis: false,
})

const emit = defineEmits<{
  overdue: []
  owner: [name: string]
  'select-issue': [issue: Issue]
  'kpi-click': [kpi: KpiFilter]
  'reorder-pinned': [newOrder: string[]]
  'unpin': [issueId: string]
  'toggle-pinned-sort': []
  browse: []
}>()

const { t } = useI18n()

// Collapsible state (per-project, singleton)
const { label } = useOwnerDisplay()
const isOwnersCollapsed = useProjectStorage('ownersCollapsed', false)
const isChartsCollapsed = useProjectStorage('chartsCollapsed', true)
const isInProgressCollapsed = useProjectStorage('inProgressCollapsed', true)
const isBlockedCollapsed = useProjectStorage('blockedCollapsed', true)
const isPinnedCollapsed = useProjectStorage('pinnedCollapsed', false)
const isReadyCollapsed = useProjectStorage('readyCollapsed', true)
</script>

<template>
  <template v-if="stats">
    <!-- KPI cards (hidden in desktop scrollable section where KPIs are in the fixed section) -->
    <TooltipProvider v-if="!hideKpis">
      <div :class="['flex flex-wrap p-0.5 -m-0.5', kpiGridCols === 5 ? 'gap-1.5' : 'gap-3']">
        <KpiCard :title="t('dashboard.kpi.workflow')" :value="stats.workflow" color="var(--color-status-deferred)" :active="activeKpiFilter === 'workflow'" :tooltip="t('dashboard.kpi.tooltip.workflow')" @click="emit('kpi-click', 'workflow')" />
        <KpiCard :title="t('dashboard.kpi.ready')" :value="stats.ready" color="var(--color-status-open)" :active="activeKpiFilter === 'ready'" :tooltip="t('dashboard.kpi.tooltip.ready')" @click="emit('kpi-click', 'ready')" />
        <KpiCard :title="t('dashboard.kpi.inProgress')" :value="stats.inProgress" color="var(--color-status-in-progress)" :active="activeKpiFilter === 'in_progress'" :tooltip="t('dashboard.kpi.tooltip.inProgress')" @click="emit('kpi-click', 'in_progress')" />
        <KpiCard :title="t('dashboard.kpi.inReview')" :value="stats.inReview" color="var(--color-status-inreview)" :active="activeKpiFilter === 'in_review'" :tooltip="t('dashboard.kpi.tooltip.inReview')" @click="emit('kpi-click', 'in_review')" />
        <KpiCard :title="t('dashboard.kpi.blocked')" :value="stats.blocked" color="var(--color-status-blocked)" :active="activeKpiFilter === 'blocked'" :tooltip="t('dashboard.kpi.tooltip.blocked')" @click="emit('kpi-click', 'blocked')" />
        <KpiCard :title="t('dashboard.kpi.deferred')" :value="stats.deferred" color="var(--color-status-deferred)" :active="activeKpiFilter === 'deferred'" :tooltip="t('dashboard.kpi.tooltip.deferred')" @click="emit('kpi-click', 'deferred')" />
        <KpiCard :title="t('dashboard.kpi.done')" :value="stats.closed" color="var(--color-status-closed)" :active="activeKpiFilter === 'done'" :tooltip="t('dashboard.kpi.tooltip.done')" @click="emit('kpi-click', 'done')" />
        <KpiCard :title="t('dashboard.kpi.all')" :value="stats.total" :active="activeKpiFilter === 'total'" :tooltip="t('dashboard.kpi.tooltip.all')" @click="emit('kpi-click', 'total')" />
      </div>
    </TooltipProvider>

    <button class="flex w-full flex-wrap justify-between gap-1 rounded border p-2 text-xs font-semibold hover:bg-accent aria-pressed:ring-2 focus-visible:ring-2" :aria-pressed="overdueOnly" @click="emit('overdue')">
      <span>{{ $t('dates.overdue') }}</span>
      <span>{{ overdueCount }} {{ overduePartial ? $t('owners.partial') : '' }}</span>
    </button>
    <section class="space-y-2 text-xs text-foreground">
      <button class="flex w-full items-center gap-2 text-foreground hover:underline" :aria-expanded="!isOwnersCollapsed" @click="isOwnersCollapsed = !isOwnersCollapsed">
        <span aria-hidden="true">{{ isOwnersCollapsed ? '›' : '⌄' }}</span>
        {{ $t('owners.title') }}
        <span class="ml-auto">{{ partial ? $t('owners.partial') : `(${owners.length})` }}</span>
      </button>
      <div v-show="!isOwnersCollapsed">
        <button v-if="slot.state === 'held'" class="flex w-full items-center justify-between gap-2 rounded bg-primary/10 px-2 py-2 text-foreground hover:underline" :title="slot.holder" @click="emit('owner', slot.holder)">
          <span>{{ $t('owners.slot') }}</span><span class="break-all font-mono">{{ label(slot.holder) }}</span>
        </button>
        <p v-else class="rounded bg-muted p-2" :class="{ 'font-semibold': slot.state === 'error' }">{{ $t('owners.slot') }}: {{ $t(`owners.${slot.state}`) }}</p>
        <button v-for="owner in owners" :key="owner.name" class="block w-full border-b px-2 py-2 text-left hover:bg-accent aria-pressed:bg-accent" :aria-pressed="assignees.includes(owner.name)" :title="owner.name" @click="emit('owner', owner.name)">
          <span class="flex justify-between gap-2">
            <span class="break-all font-mono">{{ label(owner.name) }}</span>
            <span class="shrink-0 text-foreground">{{ $t('owners.tasks', { count: owner.total }) }}</span>
          </span>
          <span v-if="owner.expired" class="block text-amber-800 dark:text-amber-400">{{ $t('owners.expiredCount', { count: owner.expired, total: owner.total }) }}</span>
          <span v-if="owner.unknown" class="block text-foreground">{{ $t('owners.unknownCount', { count: owner.unknown }) }}</span>
          <span v-if="!partial && !owner.expired && !owner.unknown" class="text-foreground">{{ $t('owners.valid') }}</span>
        </button>
        <p v-if="owners.length" class="pt-2 text-foreground">{{ $t('owners.hint') }}</p>
      </div>
    </section>

    <!-- Collapsible Charts Section -->
    <div class="space-y-2">
      <button
        class="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors w-full"
        @click="isChartsCollapsed = !isChartsCollapsed"
      >
        <svg
          class="w-3 h-3 transition-transform"
          :class="{ '-rotate-90': isChartsCollapsed }"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
        <span class="uppercase tracking-wide">{{ t('dashboard.sections.charts') }}</span>
      </button>
      <div v-show="!isChartsCollapsed" class="space-y-4 pl-5">
        <StatusChart :open="stats.open" :closed="stats.closed" />
        <PriorityChart :by-priority="stats.byPriority" />
      </div>
    </div>

    <!-- Collapsible In Progress Section -->
    <div v-if="inProgressIssues.length > 0" class="space-y-2">
      <button
        class="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors w-full"
        @click="isInProgressCollapsed = !isInProgressCollapsed"
      >
        <svg
          class="w-3 h-3 transition-transform"
          :class="{ '-rotate-90': isInProgressCollapsed }"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
        <span class="uppercase tracking-wide">{{ t('dashboard.sections.inProgress') }}</span>
        <span class="text-[10px] ml-auto">({{ inProgressIssues.length }})</span>
      </button>
      <div v-show="!isInProgressCollapsed" class="pl-5">
        <QuickList :issues="inProgressIssues" @select="emit('select-issue', $event)" />
      </div>
    </div>

    <!-- Collapsible Blocked Section -->
    <div v-if="blockedIssues.length > 0" class="space-y-2">
      <button
        class="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors w-full"
        @click="isBlockedCollapsed = !isBlockedCollapsed"
      >
        <svg
          class="w-3 h-3 transition-transform"
          :class="{ '-rotate-90': isBlockedCollapsed }"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
        <span class="uppercase tracking-wide">{{ t('dashboard.sections.blocked') }}</span>
        <span class="text-[10px] ml-auto">({{ blockedIssues.length }})</span>
      </button>
      <div v-show="!isBlockedCollapsed" class="pl-5">
        <QuickList :issues="blockedIssues" @select="emit('select-issue', $event)" />
      </div>
    </div>

    <!-- Collapsible Pinned Section -->
    <div v-if="pinnedIssues.length > 0" class="space-y-2">
      <div class="flex items-center gap-2 text-xs text-muted-foreground w-full">
        <button
          class="flex items-center gap-2 hover:text-foreground transition-colors"
          @click="isPinnedCollapsed = !isPinnedCollapsed"
        >
          <svg
            class="w-3 h-3 transition-transform"
            :class="{ '-rotate-90': isPinnedCollapsed }"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
          <span class="uppercase tracking-wide">{{ t('dashboard.sections.checkThisOut') }}</span>
        </button>
        <span class="text-[10px] ml-auto">({{ pinnedIssues.length }})</span>
        <!-- Sort mode toggle -->
        <template v-if="!isPinnedCollapsed">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger as-child>
                <button
                  class="text-muted-foreground hover:text-foreground transition-colors p-0.5 rounded"
                  @click.stop="emit('toggle-pinned-sort')"
                >
                  <!-- Pin icon (by date added) -->
                  <svg v-if="pinnedSortMode === 'added'" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M9 4v6l-2 4h10l-2-4V4" /><line x1="12" y1="16" x2="12" y2="21" /><line x1="8" y1="4" x2="16" y2="4" />
                  </svg>
                  <!-- Clock icon (by date updated) -->
                  <svg v-else-if="pinnedSortMode === 'updated'" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                  </svg>
                  <!-- Grip icon for manual mode -->
                  <svg v-else class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="9" cy="6" r="1" fill="currentColor" /><circle cx="15" cy="6" r="1" fill="currentColor" />
                    <circle cx="9" cy="12" r="1" fill="currentColor" /><circle cx="15" cy="12" r="1" fill="currentColor" />
                    <circle cx="9" cy="18" r="1" fill="currentColor" /><circle cx="15" cy="18" r="1" fill="currentColor" />
                  </svg>
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {{ pinnedSortMode === 'added' ? t('dashboard.pinnedSort.byPinDate') : pinnedSortMode === 'updated' ? t('dashboard.pinnedSort.byUpdated') : t('dashboard.pinnedSort.manual') }}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </template>
      </div>
      <div v-show="!isPinnedCollapsed" class="pl-5">
        <PinnedList
          :issues="pinnedIssues"
          :drag-enabled="pinnedSortMode === 'manual'"
          @select="emit('select-issue', $event)"
          @reorder="emit('reorder-pinned', $event)"
          @unpin="emit('unpin', $event)"
        />
      </div>
    </div>

    <!-- Collapsible Ready to Work Section -->
    <div class="space-y-2">
      <button
        class="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground transition-colors w-full"
        @click="isReadyCollapsed = !isReadyCollapsed"
      >
        <svg
          class="w-3 h-3 transition-transform"
          :class="{ '-rotate-90': isReadyCollapsed }"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
        <span class="uppercase tracking-wide">{{ t('dashboard.sections.readyToWork') }}</span>
        <span class="text-[10px] ml-auto">({{ stats.ready ?? '—' }})</span>
      </button>
      <p v-if="stats.ready === null" role="alert" class="text-xs text-destructive break-words">
        {{ t('dashboard.lists.readyFailed') }} {{ readyError }}
      </p>
      <div v-else v-show="!isReadyCollapsed" class="pl-5">
        <QuickList :issues="readyIssues" @select="emit('select-issue', $event)" />
      </div>
    </div>
  </template>

  <div v-else class="flex items-center justify-center py-8">
    <OnboardingCard v-if="showOnboarding" @browse="emit('browse')" />
    <span v-else class="text-muted-foreground text-sm">{{ t('common.loading') }}</span>
  </div>
</template>
