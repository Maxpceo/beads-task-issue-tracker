import { afterEach, expect, it, vi } from 'vitest'
import { computed, createApp, h, nextTick, ref, toRef, watch, watchEffect, type App } from 'vue'
import { createI18n, useI18n } from 'vue-i18n'
import IssueTable from '~/components/issues/IssueTable.vue'
import IssueGates from '~/components/details/IssueGates.vue'
import { TooltipProvider } from '~/components/ui/tooltip'
import type { GateControls } from '~/composables/useGates'
import type { Issue } from '~/types/issue'
import { groupIssues } from '~/utils/issue-helpers'
import ru from '../../i18n/locales/ru.json'
import en from '../../i18n/locales/en.json'

let app: App
afterEach(() => {
  app.unmount()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it.each(['flat', 'collapsed', 'expanded'])('marks retained waits in the %s table and card until a complete read', async (layout) => {
  const imports = { computed, ref, toRef, watch, watchEffect, nextTick, useI18n,
    localStorage: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
    useEpicExpand: () => ({ isEpicExpanded: () => layout === 'expanded' }) }
  for (const [name, value] of Object.entries(imports)) vi.stubGlobal(name, value)
  const epic: Issue = { id: 'e', type: 'epic', title: 'Epic', status: 'in_progress', priority: 'p2', dueAt: null,
    description: '', labels: [], comments: [], createdAt: '', updatedAt: '' }
  const task: Issue = { ...epic, id: 'e.1', type: 'task', title: 'Task', gates: [
    { id: 'g1', kind: 'bead', target: 'other-1', status: 'open' },
    { id: 'g2', kind: 'human', status: 'closed' },
  ] }
  const issue = ref(task)
  const columns = ['title', 'labels', 'assignee'].map(id => ({ id, label: id, visible: true, sortable: false }))
  const controls: GateControls = {
    state: { busy: false, adding: false, kind: 'human', value: '', decision: null, reason: '', check: null, error: '', result: '' },
    act: vi.fn(), cancel: vi.fn(),
  }
  const root = document.createElement('div')
  app = createApp(() => {
    const issues = layout === 'flat' ? [issue.value] : [epic, issue.value]
    const groupedIssues = layout === 'flat' ? undefined : groupIssues(issues, issues)
    return h(TooltipProvider, () => [h(IssueTable, { columns, issues, groupedIssues }), h(IssueGates, { issue: issue.value, controls })])
  })
  app.component('CopyableId', () => null)
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en, ru } }))
  document.body.appendChild(document.createElement('div')).id = 'zoomable-content'
  app.mount(root)
  const table = root.querySelector('table')!
  const card = root.querySelector('section')!
  expect(table.textContent).toContain('other-1')
  expect(card.textContent).toContain('Open: 1 of 2')
  expect(root.textContent).not.toContain('Unverified')
  expect(table.querySelector('.lucide-link-2')).not.toBeNull()
  expect(card.querySelector('.lucide-user-round')).not.toBeNull()
  expect(card.textContent).toContain('Human approval')
  expect(card.querySelector('article p:last-of-type')?.classList.contains('text-signal-neutral')).toBe(true)
  issue.value = { ...task, gates: [
    { id: 'g3', kind: 'gh:pr', status: 'open', target: 'long-project-name/pull/42' },
    { id: 'g4', kind: 'human', status: 'open' },
  ] }
  await nextTick()
  const waits = table.querySelector('.lucide-user-round')!.parentElement!
  expect(waits.textContent?.trim().startsWith('Approval')).toBe(true)
  expect(waits.textContent).toContain('+1')
  expect(waits.title).toContain('long-project-name/pull/42')
  issue.value = task
  for (const gates of [[{ ...task.gates![0]!, target: 'other-2' }], []]) {
    issue.value = { ...issue.value, gatesStale: true }
    await nextTick()
    const target = issue.value.gates![0]!.target!
    expect(table.textContent).toContain(`Unverified · bead ${target}`)
    expect(card.textContent).toContain(target)
    expect(card.textContent).toContain('Unknown')
    expect(card.querySelectorAll('article')).toHaveLength(issue.value.gates!.length)
    for (const entry of card.querySelectorAll('article')) expect(entry.textContent).toContain('Unverified')
    issue.value = { ...task, gates }
    await nextTick()
    expect(root.textContent).not.toContain('Unverified')
    expect(root.textContent).not.toContain('other-1')
    if (gates.length) {
      expect(card.textContent).toContain('Open: 1 of 1')
    } else {
      expect(card.textContent).not.toContain('Open: 0 of 0')
      expect(card.textContent).not.toContain(en.gates.scope)
      expect(card.querySelector('[aria-haspopup="menu"]')).not.toBeNull()
    }
    expect(card.querySelectorAll('article')).toHaveLength(gates.length)
    expect(table.textContent?.includes('other-2')).toBe(Boolean(gates.length))
  }
})

it('only collapses confirmed empty gates, keeping results and errors outside the menu', async () => {
  for (const [name, value] of Object.entries({ computed, useI18n, watchEffect })) vi.stubGlobal(name, value)
  const issue = ref<Issue>({ id: 'm', type: 'task', title: 'T', status: 'open', priority: 'p2',
    dueAt: null, description: '', labels: [], comments: [], createdAt: '', updatedAt: '' })
  const controls: GateControls = {
    state: { busy: false, adding: false, kind: 'human', value: '', decision: null, reason: '', check: null, error: 'failed', result: 'checked' },
    act: vi.fn(), cancel: vi.fn(),
  }
  const root = document.createElement('div')
  document.body.appendChild(document.createElement('div')).id = 'zoomable-content'
  app = createApp(() => h(IssueGates, { issue: issue.value, controls }))
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en, ru } }))
  app.mount(root)
  expect(root.textContent).toContain(en.gates.noData)
  issue.value = { ...issue.value, gates: [], gatesStale: true }
  await nextTick()
  expect(root.textContent).toContain(en.gates.noData)
  issue.value.gatesStale = false
  await nextTick()
  expect(root.querySelector('[aria-haspopup="menu"]')?.getAttribute('aria-label')).toBeTruthy()
  expect(root.textContent).toContain(en.gates.add)
  expect(root.querySelector('[role=alert]')?.textContent).toBe('failed')
  expect(root.querySelector('[role=status]')?.textContent).toBe('checked')
})
