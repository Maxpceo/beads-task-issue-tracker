import { expect, it, vi } from 'vitest'
import { computed, createApp, h, nextTick, ref } from 'vue'
import { createI18n, useI18n } from 'vue-i18n'
import DashboardContent from '~/components/dashboard/DashboardContent.vue'
import en from '../../i18n/locales/en.json'
import ru from '../../i18n/locales/ru.json'

vi.mock('~/components/dashboard/QuickList.vue', () => ({ default: () => null }))
vi.mock('~/components/dashboard/StatusChart.vue', () => ({ default: () => null }))
vi.mock('~/components/dashboard/PriorityChart.vue', () => ({ default: () => null }))

it('separates free, held and unavailable slots and preserves owner and overdue actions', async () => {
  vi.stubGlobal('useI18n', useI18n)
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useProjectStorage', (_: string, value: boolean) => ref(value))
  vi.stubGlobal('useTheme', () => ({ currentTheme: ref({ id: 'neon' }) }))
  const slot = ref<InstanceType<typeof DashboardContent>['$props']['slot']>({ state: 'free' })
  const late = ref(0)
  const owner = vi.fn()
  const overdue = vi.fn()
  const root = document.createElement('div')
  const portal = document.body.appendChild(document.createElement('div'))
  portal.id = 'zoomable-content'
  const app = createApp(() => h(DashboardContent, {
    slot: slot.value, owners: [], assignees: [], partial: false, onOwner: owner,
    overdueCount: late.value, overdueOnly: true, overduePartial: true, onOverdue: overdue,
    stats: { total: 1, open: 1, ready: 1, workflow: 1, inProgress: 0, inReview: 0, blocked: 0,
      deferred: 0, closed: 0, byType: {}, byPriority: { p0: 0, p1: 0, p2: 1, p3: 0, p4: 0 } },
    readyIssues: [], readyError: null, blockedIssues: [], pinnedIssues: [], inProgressIssues: [], activeKpiFilter: null,
  }))
  try {
    app.use(createI18n({ legacy: false, locale: 'ru', messages: { en, ru } }))
    app.mount(root)
    const zero = [...root.querySelectorAll<HTMLElement>('.text-lg')].find(el => el.textContent === '0')!
    expect(zero.style.color).toBe('var(--signal-neutral)')
    expect(root.querySelector<HTMLElement>('.text-lg')?.style.color).toBe('var(--signal-attention)')
    expect(zero.previousElementSibling?.classList.contains('text-signal-neutral')).toBe(true)
    expect(getComputedStyle(zero.previousElementSibling!).opacity).not.toBe('0.5')
    expect(root.querySelector('.text-signal-free')?.textContent).toContain(ru.owners.free)
    expect(root.querySelector('.text-signal-overdue')).toBeNull()
    for (const state of ['loading', 'missing', 'error'] as const) {
      slot.value = { state }
      await nextTick()
      expect(root.textContent).toContain(ru.owners[state])
      expect(root.querySelector('.text-signal-free')).toBeNull()
    }
    slot.value = { state: 'held', holder: 'agent-01' }
    late.value = 1
    await nextTick()
    const held = root.querySelector<HTMLButtonElement>('button[title="agent-01"]')!
    expect(held.textContent).toContain(ru.owners.held)
    held.click()
    expect(owner).toHaveBeenCalledWith('agent-01')
    const counter = root.querySelector('.text-signal-overdue')!.closest('button')!
    expect(counter.textContent).toContain(ru.owners.partial)
    expect(counter.getAttribute('aria-pressed')).toBe('true')
    counter.click()
    expect(overdue).toHaveBeenCalledOnce()
  } finally {
    app.unmount()
    portal.remove()
    vi.unstubAllGlobals()
  }
})
