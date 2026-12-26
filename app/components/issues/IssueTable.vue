<script setup lang="ts">
import type { Issue, IssueStatus, IssuePriority, IssueType } from '~/types/issue'
import type { ColumnConfig } from '~/types/issue'
import type { IssueGroup } from '~/composables/useIssues'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '~/components/ui/table'
import type { MetadataCondition, MetadataIndex } from '~/utils/metadata'
import MetadataSummary from './MetadataSummary.vue'
import DateSummary from './DateSummary.vue'
import GateSummary from './GateSummary.vue'
import TypeBadge from '~/components/issues/TypeBadge.vue'
import StatusBadge from '~/components/issues/StatusBadge.vue'
import PriorityBadge from '~/components/issues/PriorityBadge.vue'
import LabelBadge from '~/components/issues/LabelBadge.vue'
import { Button } from '~/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'
import { isIssueBlocked } from '~/utils/issue-helpers'
import { useNow } from '@vueuse/core'
import { useOwnerDisplay } from '~/composables/useOwnerDisplay'
import { leaseState } from '~/utils/owners'
import IssueDate from './IssueDate.vue'
import { createIssueDateFormatter } from '~/utils/date-format'
import { useIssueTableLayout } from '~/composables/useIssueTableLayout'
import { useLocale } from '~/composables/useLocale'
import { useKeyboardNavigation } from '~/composables/useKeyboardNavigation'
import { scrollBehavior } from '~/utils/motion'

const { t } = useI18n()
const { locale } = useLocale()
const { now: claimNow, label: ownerLabel } = useOwnerDisplay()
const claimClock = computed(() => new Intl.DateTimeFormat(locale.value, { hour: '2-digit', minute: '2-digit' }))
function leaseText(issue: Issue) {
  const state = leaseState(issue, claimNow.value)
  if (state === 'unknown') return t('owners.unknown')
  return t(`owners.${state}`, { time: claimClock.value.format(Date.parse(issue.leaseExpiresAt!)) })
}

const columnLabel = (colId: string, fallback: string) => {
  const key = `issues.columns.${colId}`
  return t(key) !== key ? t(key) : fallback
}

const props = defineProps<{
  issues: Issue[]
  groupedIssues?: IssueGroup[]
  columns: ColumnConfig[]
  selectedId?: string | null
  multiSelectMode?: boolean
  selectedIds?: string[]
  hasMore?: boolean
  totalCount?: number
  metadataConditions?: MetadataCondition[]
  metadataIndex?: MetadataIndex
  metadataIncomplete?: boolean
  externalSortColumn?: string | null
  externalSortDirection?: 'asc' | 'desc'
  newlyAddedIds?: Set<string>
  pinnedIds?: string[]
}>()

const emit = defineEmits<{
  select: [issue: Issue]
  edit: [issue: Issue]
  deselect: []
  'update:selectedIds': [ids: string[]]
  loadMore: []
  sort: [field: string | null, direction: 'asc' | 'desc']
  'toggle-pin': [issueId: string]
}>()

const pinnedSet = computed(() => new Set(props.pinnedIds ?? []))

// Index of the first non-pinned group (for visual separator)
const pinnedSeparatorIndex = computed(() => {
  if (!props.groupedIssues || pinnedSet.value.size === 0) return -1
  for (let i = 0; i < props.groupedIssues.length; i++) {
    const group = props.groupedIssues[i]!
    const groupId = group.epic?.id || group.children[0]?.id
    if (groupId && !pinnedSet.value.has(groupId)) return i
  }
  return -1 // all pinned, no separator needed
})

// Sorting state - sync with external (composable) state if provided
type SortDirection = 'asc' | 'desc'
const internalSortColumn = ref<string | null>('updatedAt')
const internalSortDirection = ref<SortDirection>('desc')

// Use external sort state if provided, otherwise use internal
const sortColumn = computed(() => props.externalSortColumn !== undefined ? props.externalSortColumn : internalSortColumn.value)
const sortDirection = computed(() => props.externalSortDirection !== undefined ? props.externalSortDirection : internalSortDirection.value)


const toggleSort = (columnId: string) => {
  let newDirection: SortDirection = 'asc'
  let newColumn: string | null = columnId

  if (sortColumn.value === columnId) {
    // Cycle: asc -> desc -> null -> asc -> ...
    if (sortDirection.value === 'asc') {
      newDirection = 'desc'
    } else {
      // Was desc, clear sort
      newColumn = null
      newDirection = 'asc'
    }
  }

  // Always emit sort event (including null to clear)
  emit('sort', newColumn, newDirection)

  // Update internal state as fallback
  internalSortColumn.value = newColumn
  internalSortDirection.value = newDirection
}

// Sort order for status and priority
// in_progress first (active work), then open (ready to start), then blocked, then closed
const statusOrder: Record<IssueStatus, number> = {
  in_progress: 0,
  open: 1,
  blocked: 2,
  closed: 3,
  deferred: 4,
  pinned: 5,
  hooked: 6,
}

const priorityOrder: Record<IssuePriority, number> = {
  p0: 0,
  p1: 1,
  p2: 2,
  p3: 3,
  p4: 4,
}

const typeOrder: Record<IssueType, number> = {
  bug: 0,
  feature: 1,
  task: 2,
  epic: 3,
  chore: 4,
  spike: 5,
  story: 6,
  milestone: 7,
}

// Natural sort comparison for IDs (handles multi-digit numbers correctly)
// e.g., "40b.2" < "40b.10" instead of "40b.10" < "40b.2"
const naturalCompare = (a: string, b: string): number => {
  const aParts = a.split(/(\d+)/)
  const bParts = b.split(/(\d+)/)

  for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
    const aPart = aParts[i] || ''
    const bPart = bParts[i] || ''

    // Check if both parts are numeric
    const aNum = parseInt(aPart, 10)
    const bNum = parseInt(bPart, 10)

    if (!isNaN(aNum) && !isNaN(bNum)) {
      if (aNum !== bNum) return aNum - bNum
    } else {
      // String comparison
      if (aPart < bPart) return -1
      if (aPart > bPart) return 1
    }
  }
  return 0
}

const sortedIssues = computed(() => {
  // When external sort is provided, data is already sorted by the composable
  if (props.externalSortColumn !== undefined) {
    return props.issues
  }

  if (!sortColumn.value) return props.issues

  const col = sortColumn.value
  const dir = sortDirection.value === 'asc' ? 1 : -1

  return [...props.issues].sort((a, b) => {
    let aVal: string | number | null = null
    let bVal: string | number | null = null

    switch (col) {
      case 'pinned':
        aVal = pinnedSet.value.has(a.id) ? 0 : 1
        bVal = pinnedSet.value.has(b.id) ? 0 : 1
        break
      case 'id':
        // Use natural sort for IDs
        return naturalCompare(a.id.toLowerCase(), b.id.toLowerCase()) * dir
      case 'status':
        aVal = statusOrder[a.status] ?? 99
        bVal = statusOrder[b.status] ?? 99
        break
      case 'priority':
        aVal = priorityOrder[a.priority] ?? 99
        bVal = priorityOrder[b.priority] ?? 99
        break
      case 'type':
        aVal = typeOrder[a.type] ?? 99
        bVal = typeOrder[b.type] ?? 99
        break
      case 'labels':
        // Sort by first label alphabetically, issues without labels at the end
        aVal = a.labels?.length ? a.labels[0]!.toLowerCase() : '\uffff'
        bVal = b.labels?.length ? b.labels[0]!.toLowerCase() : '\uffff'
        break
      case 'createdAt':
      case 'updatedAt':
        aVal = a[col] ? new Date(a[col]).getTime() : 0
        bVal = b[col] ? new Date(b[col]).getTime() : 0
        break
      default:
        aVal = String(a[col as keyof Issue] ?? '').toLowerCase()
        bVal = String(b[col as keyof Issue] ?? '').toLowerCase()
    }

    if (aVal < bVal) return -1 * dir
    if (aVal > bVal) return 1 * dir
    return 0
  })
})

// Epic expand/collapse state (from dedicated composable, avoids creating
// duplicate computed properties and watchers from full useIssues())
const { isEpicExpanded, toggleEpicExpand } = useEpicExpand()

const isExpanded = (epicId: string) => isEpicExpanded(epicId)

const toggleExpand = (epicId: string, event: Event) => {
  event.stopPropagation()
  toggleEpicExpand(epicId)
}

// Check if we should use hierarchical display
const useHierarchicalDisplay = computed(() => {
  return props.groupedIssues && props.groupedIssues.length > 0
})

const isSelected = (id: string) => props.multiSelectMode ? props.selectedIds?.includes(id) ?? false : props.selectedId === id
const isNewlyAdded = (id: string) => props.newlyAddedIds?.has(id) ?? false

const toggleSelect = (id: string) => {
  const current = props.selectedIds ?? []
  if (isSelected(id)) {
    emit('update:selectedIds', current.filter(i => i !== id))
  } else {
    emit('update:selectedIds', [...current, id])
  }
}

const toggleSelectAll = () => {
  const current = props.selectedIds ?? []
  if (current.length === props.issues.length) {
    emit('update:selectedIds', [])
  } else {
    emit('update:selectedIds', props.issues.map(i => i.id))
  }
}

const isAllSelected = computed(() => {
  return props.issues.length > 0 && (props.selectedIds?.length ?? 0) === props.issues.length
})

const isSomeSelected = computed(() => {
  const len = props.selectedIds?.length ?? 0
  return len > 0 && len < props.issues.length
})

const enabledColumns = computed(() =>
  props.columns.filter((col) => col.visible)
)

const { viewport, displayColumns: visibleColumns, density, layout, titleLines, drag, minWidth, maxWidth, startResize, moveResize, endResize, fit, resizeKey }
  = useIssueTableLayout(enabledColumns, toRef(props, 'multiSelectMode'))
const titleClass = computed(() => titleLines.value === 1 ? 'line-clamp-1' : titleLines.value === 2 ? 'line-clamp-2' : 'block')
const now = useNow({ interval: 30_000 })
const midnight = computed(() => new Date(now.value).setHours(0, 0, 0, 0))
const metadataColumn = computed(() => {
  const columns = visibleColumns.value
  if (columns.some(col => col.id === 'title')) return 'title'
  return columns.find(col => col.id !== 'pinned')?.id ?? columns[0]?.id
})
const progressColumn = computed(() => {
  if (layout.value.frozen.title) return 'title'
  if (visibleColumns.value.some(col => col.id === 'type')) return 'type'
  return visibleColumns.value.some(col => col.id === 'title') ? 'title' : null
})

function hasProgressRow(group: IssueGroup) {
  if (!group.epic || !group.childCount || !visibleColumns.value.length) return false
  return !progressColumn.value || (!isExpanded(group.epic.id)
    && (group.epic.status === 'in_progress' || !!group.inProgressChild))
}
const issueDate = computed(() => createIssueDateFormatter(locale.value, new Date(midnight.value)))

// Get short display ID: extract the key suffix (last segment after final hyphen)
// e.g., "task-issue-tracker-demo-22g" → "22g", "beads-demo-5tg.2" → "5tg.2"
const getShortId = (id: string) => {
  // Split off the .index suffix if present (e.g., "22g.1" → base "...22g", suffix ".1")
  const dotIndex = id.indexOf('.')
  const baseId = dotIndex > 0 ? id.slice(0, dotIndex) : id
  const indexSuffix = dotIndex > 0 ? id.slice(dotIndex) : ''

  const lastHyphen = baseId.lastIndexOf('-')
  if (lastHyphen > 0) {
    return baseId.slice(lastHyphen + 1) + indexSuffix
  }
  return id
}

// Epic border colors for visual grouping (left and right)
const epicBorderColors = [
  { left: 'border-l-purple-500', right: 'border-r-purple-500' },
  { left: 'border-l-orange-500', right: 'border-r-orange-500' },
  { left: 'border-l-pink-500', right: 'border-r-pink-500' },
  { left: 'border-l-cyan-500', right: 'border-r-cyan-500' },
  { left: 'border-l-yellow-500', right: 'border-r-yellow-500' },
  { left: 'border-l-amber-500', right: 'border-r-amber-500' },
  { left: 'border-l-violet-500', right: 'border-r-violet-500' },
  { left: 'border-l-teal-500', right: 'border-r-teal-500' },
]

const getEpicBorderColors = (index: number): { left: string; right: string } => {
  return epicBorderColors[index % epicBorderColors.length]!
}

function getIssueField(issue: Issue, field: string): string {
  return String((issue as unknown as Record<string, unknown>)[field] ?? '-')
}

// Scroll to the selected row when selectedId changes (e.g. from dashboard QuickList)
watch(() => props.selectedId, (id) => {
  if (!id) return
  nextTick(() => {
    const row = document.querySelector(`[data-issue-id="${CSS.escape(id)}"]`)
    row?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() })
  })
})

// Keyboard navigation
const flatVisibleIds = computed(() => {
  if (useHierarchicalDisplay.value && props.groupedIssues) {
    const ids: string[] = []
    for (const group of props.groupedIssues) {
      if (group.epic) {
        ids.push(group.epic.id)
        if (isExpanded(group.epic.id)) {
          for (const child of group.children) {
            ids.push(child.id)
          }
        }
      } else {
        for (const child of group.children) {
          ids.push(child.id)
        }
      }
    }
    return ids
  }
  return sortedIssues.value.map(i => i.id)
})

const issueMap = computed(() => {
  const map = new Map<string, Issue>()
  for (const issue of props.issues) map.set(issue.id, issue)
  if (props.groupedIssues) {
    for (const group of props.groupedIssues) {
      if (group.epic) map.set(group.epic.id, group.epic)
      for (const child of group.children) map.set(child.id, child)
    }
  }
  return map
})

// Full issues list (unfiltered) for checking blocker status
const { focusedId, setFocused, handleKeydown, isFocused } = useKeyboardNavigation({
  itemIds: flatVisibleIds,
  onSelect: (id) => {
    const issue = issueMap.value.get(id)
    if (issue) emit('select', issue)
  },
  onAction: (id) => {
    emit('toggle-pin', id)
  },
})
</script>

<template>
  <div ref="viewport" :data-density="density" :style="{ '--cell-padding': layout.cellPadding + 'px' }" class="issue-grid h-full rounded border border-border overflow-auto outline-none" tabindex="0" @keydown="handleKeydown" @click.self="$emit('deselect')">
    <Table class="table-fixed" :style="{ width: layout.total + 'px' }" @click.self="$emit('deselect')">
      <colgroup>
        <col v-if="multiSelectMode" style="width: 40px">
        <col v-for="col in visibleColumns" :key="col.id" :style="{ width: layout.sizes[col.id] + 'px' }">
      </colgroup>
      <TableHeader>
        <TableRow class="bg-secondary/30 hover:bg-secondary/30">
          <TableHead v-if="multiSelectMode" :data-frozen="layout.frozen.selection" :style="{ left: layout.frozen.selection }" class="w-10 px-2 !py-1.5">
            <button
              class="flex items-center justify-center w-4 h-4 rounded border transition-colors"
              :class="isAllSelected
                ? 'bg-primary border-primary text-primary-foreground'
                : isSomeSelected
                  ? 'bg-primary/50 border-primary text-primary-foreground'
                  : 'border-muted-foreground/30 hover:border-muted-foreground'"
              @click="toggleSelectAll"
            >
              <svg v-if="isAllSelected || isSomeSelected" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                <polyline v-if="isAllSelected" points="20 6 9 17 4 12" />
                <line v-else x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
          </TableHead>
          <TableHead
            v-for="col in visibleColumns"
            :key="col.id"
            :data-column="col.id"
            :data-frozen="layout.frozen[col.id]"
            :style="{ left: layout.frozen[col.id] }"
            class="relative font-medium"
            :class="[
              { 'cursor-pointer select-none hover:bg-secondary/50': col.sortable },
              col.id === 'pinned' ? '!px-1 text-center' : ''
            ]"
            @click="col.sortable && toggleSort(col.id)"
          >
            <div class="flex items-center gap-1 overflow-hidden [&>svg]:shrink-0">
              <template v-if="col.id === 'pinned'">
                <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M9 4v6l-2 4h10l-2-4V4" /><line x1="12" y1="16" x2="12" y2="21" /><line x1="8" y1="4" x2="16" y2="4" />
                </svg>
              </template>
              <span v-else class="truncate" :title="columnLabel(col.id, col.label)">{{ columnLabel(col.id, col.label) }}</span>
              <template v-if="col.sortable">
                <svg
                  v-if="sortColumn === col.id"
                  class="w-3 h-3 text-primary"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <path v-if="sortDirection === 'asc'" d="M12 19V5M5 12l7-7 7 7" />
                  <path v-else d="M12 5v14M5 12l7 7 7-7" />
                </svg>
                <svg
                  v-else
                  class="w-3 h-3 text-muted-foreground/40"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <path d="M7 15l5 5 5-5M7 9l5-5 5 5" />
                </svg>
              </template>
            </div>
            <span
              role="separator" aria-orientation="vertical" tabindex="0"
              :aria-label="t('issues.columns.resize', { column: columnLabel(col.id, col.label) })"
              :title="t('issues.columns.resizeHint')"
              :aria-valuemin="minWidth(col.id)" :aria-valuemax="maxWidth" :aria-valuenow="layout.sizes[col.id]"
              class="absolute inset-y-0 right-0 flex w-2 cursor-col-resize touch-none select-none items-center justify-end focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring hover:bg-primary/20"
              :class="{ 'bg-primary/30': drag?.id === col.id }"
              @pointerdown.stop="startResize($event, col.id)"
              @pointermove="moveResize"
              @pointerup="endResize"
              @pointercancel="endResize"
              @lostpointercapture="endResize"
              @click.stop
              @dblclick.stop="fit($event, col.id)"
              @keydown="resizeKey($event, col.id)"
            >
              <span class="h-4 w-px bg-muted-foreground/40" />
            </span>
          </TableHead>
        </TableRow>
      </TableHeader>

      <TableBody>
        <!-- Empty state -->
        <TableRow
          v-if="(useHierarchicalDisplay ? groupedIssues?.length === 0 : sortedIssues.length === 0)"
          class="hover:bg-transparent"
        >
          <TableCell
            :colspan="visibleColumns.length + (multiSelectMode ? 1 : 0)"
            class="h-24 text-center text-muted-foreground"
          >
            {{ metadataIncomplete ? $t('metadataFilter.partial') : t('issues.table.empty') }}
          </TableCell>
        </TableRow>

        <!-- Hierarchical display with grouped issues -->
        <template v-if="useHierarchicalDisplay">
          <template v-for="(group, groupIndex) in groupedIssues" :key="group.epic?.id || group.children[0]?.id">
            <!-- Pinned / non-pinned separator -->
            <TableRow
              v-if="groupIndex === pinnedSeparatorIndex && pinnedSeparatorIndex > 0"
              class="hover:bg-transparent pointer-events-none"
            >
              <TableCell :colspan="(multiSelectMode ? 1 : 0) + visibleColumns.length" class="!p-0 h-3 bg-transparent">
                <div class="h-[2px] bg-primary/80" />
              </TableCell>
            </TableRow>
            <TableRow
              v-else-if="groupIndex > 0 && (group.epic || groupedIssues?.[groupIndex - 1]?.epic)"
              aria-hidden="true" class="pointer-events-none border-0"
            >
              <TableCell
                :colspan="visibleColumns.length + (multiSelectMode ? 1 : 0)"
                class="h-2 !p-0 bg-background"
              />
            </TableRow>
            <!-- Epic row with expand/collapse -->
            <template v-if="group.epic">
              <TableRow
                :data-issue-id="group.epic.id" :aria-selected="isSelected(group.epic.id)"
                class="cursor-pointer bg-muted/40"
                :class="[
                  group.childCount > 0 ? ['border-l-4', 'border-r-4', getEpicBorderColors(groupIndex).left, getEpicBorderColors(groupIndex).right] : '',
                  hasProgressRow(group) ? 'border-b-0' : '',
                  isNewlyAdded(group.epic.id) ? 'issue-highlight-new' : '',
                  isFocused(group.epic.id) ? 'bg-primary/10 ring-1 ring-inset ring-primary/40 [--selection-focus:4px]' : ''
                ]"
                @click="setFocused(group.epic.id); multiSelectMode ? toggleSelect(group.epic.id) : $emit('select', group.epic)"
                @dblclick="!multiSelectMode && $emit('edit', group.epic)"
              >
                <TableCell v-if="multiSelectMode" :data-frozen="layout.frozen.selection" :style="{ left: layout.frozen.selection }" class="w-10 px-2">
                  <button
                    class="flex items-center justify-center w-4 h-4 rounded border transition-colors"
                    :class="isSelected(group.epic.id)
                      ? 'bg-primary border-primary text-primary-foreground'
                      : 'border-muted-foreground/30 hover:border-muted-foreground'"
                    @click.stop="toggleSelect(group.epic.id)"
                  >
                    <svg v-if="isSelected(group.epic.id)" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </button>
                </TableCell>
                <TableCell
                  v-for="col in visibleColumns" :key="col.id" :data-column="col.id"
                  :data-frozen="layout.frozen[col.id]" :style="{ left: layout.frozen[col.id] }"
                  class="overflow-hidden text-ellipsis"
                  :class="{ 'whitespace-normal': col.id === 'title', '!px-1 text-center': col.id === 'pinned' }"
                >
                  <template v-if="col.id === 'pinned'">
                    <button
                      class="flex items-center justify-center w-full transition-colors"
                      :class="pinnedSet.has(group.epic!.id) ? 'text-amber-500' : 'text-muted-foreground/30 hover:text-amber-400'"
                      @click.stop="emit('toggle-pin', group.epic!.id)"
                    >
                      <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" :fill="pinnedSet.has(group.epic!.id) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M9 4v6l-2 4h10l-2-4V4" /><line x1="12" y1="16" x2="12" y2="21" /><line x1="8" y1="4" x2="16" y2="4" />
                      </svg>
                    </button>
                  </template>

                  <template v-else-if="col.id === 'id'">
                    <div class="flex items-center gap-2">
                      <!-- Expand/collapse chevron button -->
                      <button
                        v-if="group.childCount > 0"
                        class="flex items-center justify-center w-5 h-5 rounded border border-border bg-background hover:bg-muted hover:border-muted-foreground/50 transition-colors shrink-0"
                        @click="toggleExpand(group.epic!.id, $event)"
                      >
                        <svg
                          class="w-3 h-3 text-muted-foreground transition-transform"
                          :class="{ 'rotate-90': isExpanded(group.epic!.id) }"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                        >
                          <polyline points="9 18 15 12 9 6" />
                        </svg>
                      </button>
                      <!-- Spacer when no chevron to align IDs -->
                      <div v-else class="w-5 shrink-0" />
                      <CopyableId :value="group.epic.id" :display-value="getShortId(group.epic.id)" />
                    </div>
                  </template>

                  <template v-else-if="col.id === 'type' || col.id === 'title'">
                    <div class="flex flex-wrap items-center gap-1.5" :class="{ '!flex-nowrap': col.id === 'title' }">
                      <TypeBadge v-if="col.id === 'type'" :type="group.epic.type" size="sm" />
                      <span
                        v-else
                        class="min-w-0 flex-1 text-xs font-medium [overflow-wrap:anywhere]"
                        :class="titleClass" :title="group.epic.title"
                      >{{ group.epic.title }}</span>
                      <Tooltip v-if="col.id === progressColumn && group.childCount > 0">
                        <TooltipTrigger as-child>
                          <span class="inline-flex shrink-0 cursor-help flex-col items-center gap-0.5 text-[10px] tabular-nums text-muted-foreground">
                            {{ group.closedChildCount }}/{{ group.childCount }}
                            <span
                              v-if="!hasProgressRow(group)"
                              class="h-1 w-8 max-w-full overflow-hidden rounded-full bg-muted-foreground/25"
                              role="progressbar"
                              :aria-label="t('issues.table.epicProgressAria', { closed: group.closedChildCount, total: group.childCount })"
                              :aria-valuenow="group.closedChildCount" :aria-valuemax="group.childCount" aria-valuemin="0"
                            >
                              <span
                                class="block size-full origin-left bg-primary"
                                :style="{ transform: `scaleX(${group.closedChildCount / group.childCount})` }"
                              />
                            </span>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p>{{ t('issues.table.childSummary', { closed: group.closedChildCount, total: group.childCount }, group.childCount) }}</p>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                    <DateSummary v-if="col.id === 'title' && (group.epic.dueAt !== null || group.epic.status === 'deferred' || group.epic.deferUntil)" :issue="group.epic" />
                    <GateSummary v-if="col.id === 'title' && group.epic.gates?.length" :issue="group.epic" />
                  </template>

                  <template v-else-if="col.id === 'status'">
                    <StatusBadge :status="isIssueBlocked(group.epic) ? 'blocked' : group.epic.status" :blocked-by="group.epic.blockedBy" size="sm" />
                  </template>

                  <template v-else-if="col.id === 'priority'">
                    <PriorityBadge :priority="group.epic.priority" size="sm" />
                  </template>

                  <template v-else-if="col.id === 'labels'">
                    <div v-if="group.epic.labels?.length" class="flex flex-wrap gap-1">
                      <LabelBadge
                        v-for="label in group.epic.labels"
                        :key="label"
                        :label="label"
                        size="sm"
                      />
                    </div>
                    <span v-else class="text-xs text-muted-foreground">-</span>
                  </template>

                  <template v-else-if="col.id === 'assignee'">
                    <div v-if="group.epic.assignee?.trim()" class="whitespace-normal text-xs leading-tight text-foreground" :title="group.epic.assignee">
                      <div class="break-all font-mono">{{ ownerLabel(group.epic.assignee) }}</div>
                      <div class="text-[11px]" :class="leaseState(group.epic, claimNow) === 'expired' ? 'text-signal-attention' : 'text-signal-neutral'">
                        {{ leaseText(group.epic) }}
                      </div>
                    </div>
                    <span v-else>—</span>
                  </template>

                  <IssueDate
                    v-else-if="col.id === 'createdAt' || col.id === 'updatedAt'"
                    :value="group.epic[col.id]" :format="issueDate"
                  />

                  <template v-else-if="col.id === 'commentCount'">
                    <span v-if="group.epic.commentCount" class="text-xs text-muted-foreground">{{ group.epic.commentCount }}</span>
                    <span v-else class="text-xs text-muted-foreground">-</span>
                  </template>

                  <template v-else>
                    <span class="text-xs">{{ getIssueField(group.epic, col.id) }}</span>
                  </template>
                  <MetadataSummary v-if="metadataConditions?.length && col.id === metadataColumn" class="whitespace-normal" :conditions="metadataConditions" :fields="metadataIndex?.get(group.epic.id)" />
                </TableCell>
              </TableRow>

              <!-- Full progress for collapsed active epics or when both inline hosts are hidden. -->
              <TableRow
                v-if="hasProgressRow(group)"
                class="border-l-4 border-r-4 border-t-0 bg-muted/40 hover:bg-muted/40"
                :class="[getEpicBorderColors(groupIndex).left, getEpicBorderColors(groupIndex).right]"
              >
                <TableCell v-if="multiSelectMode" class="!py-1 !px-0" />
                <!-- Progress across the first two visible columns -->
                <TableCell
                  :colspan="Math.min(2, visibleColumns.length)" class="!py-1 !px-3"
                  :data-frozen="layout.frozen.title && layout.frozen.id"
                  :style="{ left: layout.frozen.id }"
                >
                  <div class="flex items-center gap-2">
                    <div
                      class="flex-1 h-1.5 bg-muted rounded-full overflow-hidden"
                      role="progressbar"
                      :aria-valuenow="Math.round(group.closedChildCount / group.childCount * 100)"
                      aria-valuemin="0"
                      aria-valuemax="100"
                      :aria-label="t('issues.table.epicProgressAria', { closed: group.closedChildCount, total: group.childCount })"
                    >
                      <div
                        class="h-full w-full origin-left transition-transform bg-[var(--color-status-in-progress)]"
                        :style="{ transform: `scaleX(${group.closedChildCount / group.childCount})` }"
                      />
                    </div>
                    <span class="text-[10px] text-muted-foreground font-medium shrink-0">
                      <template v-if="progressColumn">{{ Math.round(group.closedChildCount / group.childCount * 100) }}%</template>
                      <template v-else>{{ group.closedChildCount }}/{{ group.childCount }}</template>
                    </span>
                  </div>
                </TableCell>
                <!-- Preview the current child only while collapsed. -->
                <TableCell v-if="visibleColumns.length > 2" :colspan="visibleColumns.length - 2" class="!py-1 !px-3">
                  <div v-if="group.inProgressChild && group.epic && !isExpanded(group.epic.id)" class="flex items-center gap-1.5 text-[10px] text-muted-foreground min-w-0">
                    <span class="text-primary">▸</span>
                    <span class="font-mono font-medium" :style="{ color: `var(--color-priority-${group.inProgressChild.priority})` }">{{ getShortId(group.inProgressChild.id) }}</span>
                    <div class="truncate">{{ group.inProgressChild.title }}
                      <DateSummary v-if="(group.inProgressChild.dueAt !== null || group.inProgressChild.status === 'deferred' || group.inProgressChild.deferUntil)" :issue="group.inProgressChild" />
                      <GateSummary v-if="group.inProgressChild.gates?.length" :issue="group.inProgressChild" />
                    </div>
                  </div>
                </TableCell>
              </TableRow>

              <!-- Child rows (when expanded) -->
              <template v-if="isExpanded(group.epic.id)">
                <TableRow
                  v-for="child in group.children"
                  :key="child.id"
                  :data-issue-id="child.id" :aria-selected="isSelected(child.id)"
                  class="cursor-pointer border-l-4 border-r-4"
                  :class="[
                    getEpicBorderColors(groupIndex).left,
                    getEpicBorderColors(groupIndex).right,
                    isNewlyAdded(child.id) ? 'issue-highlight-new' : '',
                    isFocused(child.id) ? 'bg-primary/10 ring-1 ring-inset ring-primary/40 [--selection-focus:4px]' : ''
                  ]"
                  @click="setFocused(child.id); multiSelectMode ? toggleSelect(child.id) : $emit('select', child)"
                  @dblclick="!multiSelectMode && $emit('edit', child)"
                >
                  <TableCell v-if="multiSelectMode" :data-frozen="layout.frozen.selection" :style="{ left: layout.frozen.selection }" class="w-10 px-2">
                    <button
                      class="flex items-center justify-center w-4 h-4 rounded border transition-colors"
                      :class="isSelected(child.id)
                        ? 'bg-primary border-primary text-primary-foreground'
                        : 'border-muted-foreground/30 hover:border-muted-foreground'"
                      @click.stop="toggleSelect(child.id)"
                    >
                      <svg v-if="isSelected(child.id)" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </button>
                  </TableCell>
                  <TableCell
                    v-for="col in visibleColumns" :key="col.id" :data-column="col.id"
                    :data-frozen="layout.frozen[col.id]" :style="{ left: layout.frozen[col.id] }"
                    class="overflow-hidden text-ellipsis"
                    :class="{ 'whitespace-normal': col.id === 'title', '!px-1 text-center': col.id === 'pinned' }"
                  >
                    <template v-if="col.id === 'pinned'">
                      <button
                        class="flex items-center justify-center w-full transition-colors"
                        :class="pinnedSet.has(child.id) ? 'text-amber-500' : 'text-muted-foreground/30 hover:text-amber-400'"
                        @click.stop="emit('toggle-pin', child.id)"
                      >
                        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" :fill="pinnedSet.has(child.id) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M9 4v6l-2 4h10l-2-4V4" /><line x1="12" y1="16" x2="12" y2="21" /><line x1="8" y1="4" x2="16" y2="4" />
                        </svg>
                      </button>
                    </template>

                    <template v-else-if="col.id === 'id'">
                      <div class="pl-10">
                        <CopyableId :value="child.id" :display-value="getShortId(child.id)" />
                      </div>
                    </template>

                    <template v-else-if="col.id === 'type'">
                      <TypeBadge :type="child.type" size="sm" />
                    </template>

                    <template v-else-if="col.id === 'title'">
                      <span class="text-xs font-medium [overflow-wrap:anywhere]" :class="titleClass" :title="child.title">{{ child.title }}</span>
                      <DateSummary v-if="(child.dueAt !== null || child.status === 'deferred' || child.deferUntil)" :issue="child" />
                      <GateSummary v-if="child.gates?.length" :issue="child" />
                    </template>

                    <template v-else-if="col.id === 'status'">
                      <StatusBadge :status="isIssueBlocked(child) ? 'blocked' : child.status" :blocked-by="child.blockedBy" size="sm" />
                    </template>

                    <template v-else-if="col.id === 'priority'">
                      <PriorityBadge :priority="child.priority" size="sm" />
                    </template>

                    <template v-else-if="col.id === 'labels'">
                      <div v-if="child.labels?.length" class="flex flex-wrap gap-1">
                        <LabelBadge
                          v-for="label in child.labels"
                          :key="label"
                          :label="label"
                          size="sm"
                        />
                      </div>
                      <span v-else class="text-xs text-muted-foreground">-</span>
                    </template>

                    <template v-else-if="col.id === 'assignee'">
                      <div v-if="child.assignee?.trim()" class="whitespace-normal text-xs leading-tight text-foreground" :title="child.assignee">
                        <div class="break-all font-mono">{{ ownerLabel(child.assignee) }}</div>
                        <div class="text-[11px]" :class="leaseState(child, claimNow) === 'expired' ? 'text-signal-attention' : 'text-signal-neutral'">
                          {{ leaseText(child) }}
                        </div>
                      </div>
                      <span v-else>—</span>
                    </template>

                    <IssueDate
                      v-else-if="col.id === 'createdAt' || col.id === 'updatedAt'"
                      :value="child[col.id]" :format="issueDate"
                    />

                    <template v-else-if="col.id === 'commentCount'">
                      <span v-if="child.commentCount" class="text-xs text-muted-foreground">{{ child.commentCount }}</span>
                      <span v-else class="text-xs text-muted-foreground">-</span>
                    </template>

                    <template v-else>
                      <span class="text-xs">{{ getIssueField(child, col.id) }}</span>
                    </template>
                    <MetadataSummary v-if="metadataConditions?.length && col.id === metadataColumn" class="whitespace-normal" :conditions="metadataConditions" :fields="metadataIndex?.get(child.id)" />
                  </TableCell>
                </TableRow>
              </template>
            </template>

            <!-- Non-epic issues (orphans or regular issues) -->
            <template v-else>
              <TableRow
                v-for="issue in group.children"
                :key="issue.id"
                :data-issue-id="issue.id" :aria-selected="isSelected(issue.id)"
                class="cursor-pointer"
                :class="[
                  isNewlyAdded(issue.id) ? 'issue-highlight-new' : '',
                  isFocused(issue.id) ? 'bg-primary/10 ring-1 ring-inset ring-primary/40 [--selection-focus:4px]' : ''
                ]"
                @click="setFocused(issue.id); multiSelectMode ? toggleSelect(issue.id) : $emit('select', issue)"
                @dblclick="!multiSelectMode && $emit('edit', issue)"
              >
                <TableCell v-if="multiSelectMode" :data-frozen="layout.frozen.selection" :style="{ left: layout.frozen.selection }" class="w-10 px-2">
                  <button
                    class="flex items-center justify-center w-4 h-4 rounded border transition-colors"
                    :class="isSelected(issue.id)
                      ? 'bg-primary border-primary text-primary-foreground'
                      : 'border-muted-foreground/30 hover:border-muted-foreground'"
                    @click.stop="toggleSelect(issue.id)"
                  >
                    <svg v-if="isSelected(issue.id)" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </button>
                </TableCell>
                <TableCell
                  v-for="col in visibleColumns" :key="col.id" :data-column="col.id"
                  :data-frozen="layout.frozen[col.id]" :style="{ left: layout.frozen[col.id] }"
                  class="overflow-hidden text-ellipsis"
                  :class="{ 'whitespace-normal': col.id === 'title', '!px-1 text-center': col.id === 'pinned' }"
                >
                  <template v-if="col.id === 'pinned'">
                    <button
                      class="flex items-center justify-center w-full transition-colors"
                      :class="pinnedSet.has(issue.id) ? 'text-amber-500' : 'text-muted-foreground/30 hover:text-amber-400'"
                      @click.stop="emit('toggle-pin', issue.id)"
                    >
                      <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" :fill="pinnedSet.has(issue.id) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M9 4v6l-2 4h10l-2-4V4" /><line x1="12" y1="16" x2="12" y2="21" /><line x1="8" y1="4" x2="16" y2="4" />
                      </svg>
                    </button>
                  </template>

                  <template v-else-if="col.id === 'id'">
                    <div class="pl-7">
                      <CopyableId :value="issue.id" :display-value="getShortId(issue.id)" />
                    </div>
                  </template>

                  <template v-else-if="col.id === 'type'">
                    <TypeBadge :type="issue.type" size="sm" />
                  </template>

                  <template v-else-if="col.id === 'title'">
                    <span class="text-xs font-medium [overflow-wrap:anywhere]" :class="titleClass" :title="issue.title">{{ issue.title }}</span>
                    <DateSummary v-if="(issue.dueAt !== null || issue.status === 'deferred' || issue.deferUntil)" :issue="issue" />
                    <GateSummary v-if="issue.gates?.length" :issue="issue" />
                  </template>

                  <template v-else-if="col.id === 'status'">
                    <StatusBadge :status="isIssueBlocked(issue) ? 'blocked' : issue.status" :blocked-by="issue.blockedBy" size="sm" />
                  </template>

                  <template v-else-if="col.id === 'priority'">
                    <PriorityBadge :priority="issue.priority" size="sm" />
                  </template>

                  <template v-else-if="col.id === 'labels'">
                    <div v-if="issue.labels?.length" class="flex flex-wrap gap-1">
                      <LabelBadge
                        v-for="label in issue.labels"
                        :key="label"
                        :label="label"
                        size="sm"
                      />
                    </div>
                    <span v-else class="text-xs text-muted-foreground">-</span>
                  </template>

                  <template v-else-if="col.id === 'assignee'">
                    <div v-if="issue.assignee?.trim()" class="whitespace-normal text-xs leading-tight text-foreground" :title="issue.assignee">
                      <div class="break-all font-mono">{{ ownerLabel(issue.assignee) }}</div>
                      <div class="text-[11px]" :class="leaseState(issue, claimNow) === 'expired' ? 'text-signal-attention' : 'text-signal-neutral'">
                        {{ leaseText(issue) }}
                      </div>
                    </div>
                    <span v-else>—</span>
                  </template>

                  <IssueDate
                    v-else-if="col.id === 'createdAt' || col.id === 'updatedAt'"
                    :value="issue[col.id]" :format="issueDate"
                  />

                  <template v-else-if="col.id === 'commentCount'">
                    <span v-if="issue.commentCount" class="text-xs text-muted-foreground">{{ issue.commentCount }}</span>
                    <span v-else class="text-xs text-muted-foreground">-</span>
                  </template>

                  <template v-else>
                    <span class="text-xs">{{ getIssueField(issue, col.id) }}</span>
                  </template>
                  <MetadataSummary v-if="metadataConditions?.length && col.id === metadataColumn" class="whitespace-normal" :conditions="metadataConditions" :fields="metadataIndex?.get(issue.id)" />
                </TableCell>
              </TableRow>
            </template>
          </template>
        </template>

        <!-- Flat display (fallback when no grouped issues) -->
        <template v-else>
          <TableRow
            v-for="issue in sortedIssues"
            :key="issue.id"
            :data-issue-id="issue.id" :aria-selected="isSelected(issue.id)"
            class="cursor-pointer"
            :class="[
              isNewlyAdded(issue.id) ? 'issue-highlight-new' : '',
              isFocused(issue.id) ? 'bg-primary/10 ring-1 ring-inset ring-primary/40 [--selection-focus:4px]' : ''
            ]"
            @click="setFocused(issue.id); multiSelectMode ? toggleSelect(issue.id) : $emit('select', issue)"
            @dblclick="!multiSelectMode && $emit('edit', issue)"
          >
            <TableCell v-if="multiSelectMode" :data-frozen="layout.frozen.selection" :style="{ left: layout.frozen.selection }" class="w-10 px-2">
              <button
                class="flex items-center justify-center w-4 h-4 rounded border transition-colors"
                :class="isSelected(issue.id)
                  ? 'bg-primary border-primary text-primary-foreground'
                  : 'border-muted-foreground/30 hover:border-muted-foreground'"
                @click.stop="toggleSelect(issue.id)"
              >
                <svg v-if="isSelected(issue.id)" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </button>
            </TableCell>
            <TableCell
              v-for="col in visibleColumns" :key="col.id" :data-column="col.id"
              :data-frozen="layout.frozen[col.id]" :style="{ left: layout.frozen[col.id] }"
              class="overflow-hidden text-ellipsis"
              :class="{ 'whitespace-normal': col.id === 'title', '!px-1 text-center': col.id === 'pinned' }"
            >
              <template v-if="col.id === 'pinned'">
                <button
                  class="flex items-center justify-center w-full transition-colors"
                  :class="pinnedSet.has(issue.id) ? 'text-amber-500' : 'text-muted-foreground/30 hover:text-amber-400'"
                  @click.stop="emit('toggle-pin', issue.id)"
                >
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" :fill="pinnedSet.has(issue.id) ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2">
                    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                  </svg>
                </button>
              </template>

              <template v-else-if="col.id === 'id'">
                <div class="pl-7">
                  <CopyableId :value="issue.id" :display-value="getShortId(issue.id)" />
                </div>
              </template>

              <template v-else-if="col.id === 'type'">
                <TypeBadge :type="issue.type" size="sm" />
              </template>

              <template v-else-if="col.id === 'title'">
                <span class="text-xs font-medium [overflow-wrap:anywhere]" :class="titleClass" :title="issue.title">{{ issue.title }}</span>
                <DateSummary v-if="(issue.dueAt !== null || issue.status === 'deferred' || issue.deferUntil)" :issue="issue" />
                <GateSummary v-if="issue.gates?.length" :issue="issue" />
              </template>

              <template v-else-if="col.id === 'status'">
                <StatusBadge :status="isIssueBlocked(issue) ? 'blocked' : issue.status" :blocked-by="issue.blockedBy" size="sm" />
              </template>

              <template v-else-if="col.id === 'priority'">
                <PriorityBadge :priority="issue.priority" size="sm" />
              </template>

              <template v-else-if="col.id === 'labels'">
                <div v-if="issue.labels?.length" class="flex flex-wrap gap-1">
                  <LabelBadge
                    v-for="label in issue.labels"
                    :key="label"
                    :label="label"
                    size="sm"
                  />
                </div>
                <span v-else class="text-xs text-muted-foreground">-</span>
              </template>

              <template v-else-if="col.id === 'assignee'">
                <div v-if="issue.assignee?.trim()" class="whitespace-normal text-xs leading-tight text-foreground" :title="issue.assignee">
                  <div class="break-all font-mono">{{ ownerLabel(issue.assignee) }}</div>
                  <div class="text-[11px]" :class="leaseState(issue, claimNow) === 'expired' ? 'text-signal-attention' : 'text-signal-neutral'">
                    {{ leaseText(issue) }}
                  </div>
                </div>
                <span v-else>—</span>
              </template>

              <IssueDate
                v-else-if="col.id === 'createdAt' || col.id === 'updatedAt'"
                :value="issue[col.id]" :format="issueDate"
              />

              <template v-else-if="col.id === 'commentCount'">
                <span v-if="issue.commentCount" class="text-xs text-muted-foreground">{{ issue.commentCount }}</span>
                <span v-else class="text-xs text-muted-foreground">-</span>
              </template>

              <template v-else>
                <span class="text-xs">{{ getIssueField(issue, col.id) }}</span>
              </template>
              <MetadataSummary v-if="metadataConditions?.length && col.id === metadataColumn" class="whitespace-normal" :conditions="metadataConditions" :fields="metadataIndex?.get(issue.id)" />
            </TableCell>
          </TableRow>
        </template>
      </TableBody>
    </Table>
    <!-- Keep the scroll range stable when shrinking a column at the right edge. -->
    <div v-if="drag" aria-hidden="true" class="h-0" :style="{ width: drag.extent + 'px' }" />

    <!-- Load More Button -->
    <div v-if="hasMore" class="flex justify-center py-4 border-t border-border">
      <Button variant="outline" size="sm" @click="emit('loadMore')">
        {{ t('issues.table.loadMore', { remaining: (totalCount ?? 0) - issues.length }) }}
      </Button>
    </div>
  </div>
</template>

<style scoped>
.issue-grid :deep([data-column]) {
  padding-inline: var(--cell-padding);
}
.issue-grid :deep(th[data-column="id"]) {
  padding-left: calc(1.25rem + var(--cell-padding));
}

/* Paint cells rather than the row so hover, focus and sticky columns share one selection. */
.issue-grid :deep(tr[aria-selected="true"] > td) {
  --selection-edge: var(--signal-active);
  background-color: color-mix(in srgb, var(--background), #1684ef 25%);
  box-shadow: inset 0 1px var(--selection-edge), inset 0 -1px var(--selection-edge),
    inset var(--selection-left, 0px) 0 var(--selection-edge), inset var(--selection-right, 0px) 0 var(--selection-edge);
}
.issue-grid :deep(tr[aria-selected="true"] > td:first-child) {
  --selection-left: var(--selection-focus, 2px);
}
.issue-grid :deep(tr[aria-selected="true"] > td:last-child) {
  --selection-right: -1px;
}
.issue-grid :deep(tr[aria-selected="true"] > td[data-frozen]::before),
.issue-grid :deep(tr[aria-selected="true"] > td[data-frozen]::after) {
  content: none;
}

.issue-grid[data-density="compact"] :deep(tr[data-issue-id] > td) {
  padding-block: 0.125rem !important;
}
.issue-grid[data-density="spacious"] :deep(tr[data-issue-id] > td) {
  padding-block: 0.75rem !important;
}

/* Keep row selection and hover above an opaque base as other cells scroll underneath. */
.issue-grid :deep([data-frozen]) {
  position: sticky;
  z-index: 1;
  background-color: inherit;
  box-shadow: 1px 0 var(--border);
}
.issue-grid :deep([data-frozen]::before),
.issue-grid :deep([data-frozen]::after) {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.issue-grid :deep([data-frozen]::before) {
  z-index: -2;
  background-color: var(--background);
}
.issue-grid :deep([data-frozen]::after) {
  z-index: -1;
  background-color: inherit;
}
.issue-grid :deep(th[data-frozen]::before) {
  background-color: var(--card);
}
</style>
