import { computed, ref, watch, type Ref } from 'vue'
import { createGlobalState, useElementSize } from '@vueuse/core'
import type { ColumnConfig } from '~/types/issue'
import { useProjectStorage } from './useProjectStorage'

// Initial and minimum widths in CSS pixels, including padding and sort icons.
const sizes: Record<string, [number, number]> = {
  id: [126, 96], type: [112, 78], labels: [104, 64], pinned: [44, 40],
  title: [280, 100], status: [126, 88], priority: [112, 68], assignee: [144, 80],
  createdAt: [148, 96], updatedAt: [148, 96], commentCount: [148, 64],
}
const MAX_WIDTH = 32_767
const initialWidth = (id: string) => sizes[id]?.[0] ?? 120
const minWidth = (id: string) => sizes[id]?.[1] ?? 64
const clamp = (id: string, value: number) => Math.round(Math.max(minWidth(id), Math.min(MAX_WIDTH, value)))

/** Shared by the settings menu and the table; independent of visibility and order. */
export const useTablePreferences = createGlobalState(() => {
  const widths = useProjectStorage<Record<string, number>>('columnWidths', {})
  const titleLines = useProjectStorage<1 | 2 | 0>('titleLines', 2)
  const density = useProjectStorage<'compact' | 'standard' | 'spacious'>('tableDensity', 'standard')
  const freezeIdentity = useProjectStorage('freezeIdentity', false)
  const resetWidths = () => { widths.value = {} }
  return { widths, titleLines, density, freezeIdentity, resetWidths }
})

/** Measure only real cells, not spanning progress or empty-state rows. */
function measureColumn(handle: HTMLElement): number {
  const head = handle.closest('th')!
  const table = head.closest('table')!
  const sample = table.cloneNode(false) as HTMLTableElement
  sample.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;table-layout:auto;width:max-content;top:0;left:0'
  for (const row of table.rows) {
    const cell = row.cells[head.cellIndex]
    if (!cell?.hasAttribute('data-column')) continue
    const copy = cell.cloneNode(true) as HTMLTableCellElement
    copy.removeAttribute('data-frozen')
    copy.style.left = ''
    copy.style.whiteSpace = 'nowrap'
    sample.insertRow().append(copy)
  }
  table.after(sample)
  try {
    // offsetWidth is in layout pixels even when the app applies CSS zoom.
    return sample.offsetWidth + 2
  } finally {
    sample.remove()
  }
}

/** Size columns independently and persist only the final pointer position. */
export function useIssueTableLayout(columns: Ref<ColumnConfig[]>, multiSelect: Ref<boolean | undefined>) {
  const { widths, titleLines, density, freezeIdentity } = useTablePreferences()
  // Move frozen columns to the front for display only. Never rewrite the user's order.
  const displayColumns = computed(() => {
    if (!freezeIdentity.value) return columns.value
    const leading = ['id', 'title']
    const rank = (id: string) => leading.includes(id) ? leading.indexOf(id) : leading.length
    return [...columns.value].sort((a, b) => rank(a.id) - rank(b.id))
  })
  const viewport = ref<HTMLElement>()
  const { width } = useElementSize(viewport)
  const drag = ref<{
    id: string
    pointer: number
    x: number
    start: number
    current: number
    scroll: number
    scale: number
    titleWidth?: number
    extent: number
    frozen: Record<string, string>
  }>()
  watch([widths, displayColumns, multiSelect], () => { drag.value = undefined }, { flush: 'sync' })

  const layout = computed(() => {
    const result: Record<string, number> = {}
    let total = multiSelect.value ? 40 : 0
    // Reserve saved widths, but don't reflow around the moving divider until release.
    let preferred = total
    let paddedCount = 0
    for (const { id } of displayColumns.value) {
      const saved = widths.value?.[id]
      if (Number.isFinite(saved)) preferred += clamp(id, saved!)
      else {
        preferred += initialWidth(id)
        if (id !== 'pinned') paddedCount++
      }
    }
    const deficit = width.value > 0 ? Math.max(0, preferred - width.value) : 0
    const trim = paddedCount ? Math.min(8, Math.ceil(deficit / paddedCount)) : 0
    for (const { id } of displayColumns.value) {
      const saved = widths.value?.[id]
      // Match the reduction from 8px to 4px on each side. Pins are already compact.
      const initial = initialWidth(id) - (id === 'pinned' ? 0 : trim)
      const size = drag.value?.id === id ? drag.value.current
        : Number.isFinite(saved) ? clamp(id, saved!) : initial
      result[id] = size
      total += size
    }
    if (result.title && width.value > 0 && drag.value?.id !== 'title' && !Number.isFinite(widths.value?.title)) {
      // Keep later dividers under the pointer; reflow once the resize is committed.
      // Leave room for a date and its icon even when the full column set needs scrolling.
      const auto = drag.value?.titleWidth ?? clamp('title', Math.max(160, Math.floor(width.value) - (total - result.title)))
      total += auto - result.title
      result.title = auto
    }
    // Leave room to reach the scrollable columns even after zooming or resizing.
    const frozen: Record<string, string> = {}
    if (freezeIdentity.value && (drag.value || total > width.value)) {
      let left = 0
      for (const id of ['selection', 'id', 'title']) {
        const size = id === 'selection' ? (multiSelect.value ? 40 : 0) : result[id]
        if (!size) continue
        // Keep the grabbed divider in the same coordinate system until release.
        if (drag.value ? drag.value.frozen[id] === undefined : left + size + 96 > width.value) break
        frozen[id] = left + 'px'
        left += size
      }
    }
    return { sizes: result, total, frozen, cellPadding: 8 - trim / 2 }
  })

  function save(id: string, size: number) {
    widths.value = { ...widths.value, [id]: clamp(id, size) }
  }
  function startResize(event: PointerEvent, id: string) {
    if (event.button !== 0 || drag.value) return
    const start = layout.value.sizes[id]!
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    const scale = handle.offsetWidth ? handle.getBoundingClientRect().width / handle.offsetWidth : 1
    drag.value = {
      id, scale, pointer: event.pointerId, x: event.clientX, start, current: start,
      scroll: viewport.value?.scrollLeft ?? 0,
      extent: viewport.value?.scrollWidth ?? layout.value.total,
      frozen: layout.value.frozen,
      titleWidth: layout.value.sizes.title,
    }
  }
  function moveResize(event: PointerEvent) {
    const d = drag.value
    if (!d || d.pointer !== event.pointerId) return
    const delta = d.frozen[d.id] !== undefined ? 0 : (viewport.value?.scrollLeft ?? 0) - d.scroll
    d.current = clamp(d.id, d.start + (event.clientX - d.x) / d.scale + delta)
  }
  function endResize(event: PointerEvent) {
    const d = drag.value
    if (!d || d.pointer !== event.pointerId) return
    if (event.type === 'pointerup') {
      moveResize(event)
      if (d.start !== d.current) save(d.id, d.current)
    }
    drag.value = undefined
  }
  function fit(event: Event, id: string) {
    save(id, measureColumn(event.currentTarget as HTMLElement))
  }
  function resizeKey(event: KeyboardEvent, id: string) {
    if (event.key === 'Enter') fit(event, id)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      save(id, layout.value.sizes[id]! + (event.key === 'ArrowLeft' ? -10 : 10))
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
  return { viewport, displayColumns, density, layout, titleLines, drag, minWidth, maxWidth: MAX_WIDTH, startResize, moveResize, endResize, fit, resizeKey }
}
