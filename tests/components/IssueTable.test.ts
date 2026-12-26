import { afterEach, expect, it, vi } from 'vitest'
import { computed, createApp, h, nextTick, ref, toRef, watch, watchEffect, type App } from 'vue'
import { createI18n, useI18n } from 'vue-i18n'
import IssueTable from '~/components/issues/IssueTable.vue'
import { TooltipProvider } from '~/components/ui/tooltip'
import type { Issue } from '~/types/issue'
import en from '../../i18n/locales/en.json'
import ru from '../../i18n/locales/ru.json'

let app: App
afterEach(() => {
  app.unmount()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it.each([false, true])('marks only selected rows, independent of hover and focus (grouped: %s)', async (grouped) => {
  const imports = { computed, ref, toRef, watch, watchEffect, nextTick, useI18n,
    localStorage: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
    useEpicExpand: () => ({ isEpicExpanded: () => true }) }
  for (const [name, value] of Object.entries(imports)) vi.stubGlobal(name, value)
  const epic: Issue = { id: 'e', type: 'epic', title: 'Epic', status: 'open', priority: 'p2', dueAt: null,
    description: '', labels: [], comments: [], createdAt: '', updatedAt: '' }
  const child: Issue = { ...epic, id: 'e.1', type: 'task', title: 'Child' }
  const orphan = { ...child, id: 'other', title: 'Independent' }
  const issues = [epic, child, orphan]
  const groupedIssues = grouped ? [
    { epic, children: [child], childCount: 1, closedChildCount: 0 },
    { epic: null, children: [orphan], childCount: 0, closedChildCount: 0 },
  ] : undefined
  const columns = [{ id: 'title', label: 'Title', visible: true, sortable: false }]
  const multi = ref(false)
  const root = document.createElement('div')
  app = createApp(() => h(TooltipProvider, () => h(IssueTable, {
    columns, issues, groupedIssues, multiSelectMode: multi.value, selectedId: epic.id, selectedIds: [child.id, orphan.id],
  })))
  app.component('CopyableId', () => null)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en, ru } }))
  document.body.appendChild(document.createElement('div')).id = 'zoomable-content'
  app.mount(root)
  const selected = () => [...root.querySelectorAll('tr[aria-selected="true"]')].map(row => row.getAttribute('data-issue-id')).sort()
  expect(selected()).toEqual(['e'])
  const other = root.querySelector<HTMLElement>('[data-issue-id="other"]')!
  other.dispatchEvent(new MouseEvent('mouseover'))
  other.click()
  await nextTick()
  expect(selected()).toEqual(['e'])
  multi.value = true
  await nextTick()
  expect(selected()).toEqual(['e.1', 'other'])
})
