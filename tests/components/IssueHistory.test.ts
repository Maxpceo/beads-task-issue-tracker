import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, type App } from 'vue'
import { createI18n, useI18n } from 'vue-i18n'
import IssueHistory from '~/components/details/IssueHistory.vue'
import type { HistoryRows, Issue } from '~/types/issue'
import { historyFeed } from '~/utils/issue-history'
import en from '../../i18n/locales/en.json'
import ru from '../../i18n/locales/ru.json'

vi.mock('~/composables/useMultiCopy', () => ({
  useMultiCopy: () => ({ isCopied: () => false, copyIssueId: vi.fn() }),
}))

let app: App
afterEach(() => {
  app.unmount()
  vi.unstubAllGlobals()
})

function render(events: HistoryRows<'events'>, locale: 'ru' | 'en' = 'en') {
  vi.stubGlobal('useI18n', useI18n)
  const root = document.createElement('div')
  const state = { tab: 'history' as const, feed: historyFeed(events, []), loading: false, errors: [], assignments: null }
  app = createApp(() => h(IssueHistory, { issue: { id: 'a' } as Issue, controls: { state, open: vi.fn() } }))
  app.use(createI18n({ legacy: false, locale, messages: { en, ru } }))
  app.mount(root)
  return root
}

const event = { event_type: 'updated', actor: 'agent', created_at: new Date(2026, 11, 21, 0, 8, 39).toISOString() }

it('groups local calendar days without reordering ties or assigning a date to unknown timestamps', () => {
  const root = render([
    { ...event, event_type: 'created', created_at: new Date(2026, 11, 20, 23, 59).toISOString() },
    { ...event, event_type: 'comment', comment: 'first' },
    { ...event, event_type: 'comment', comment: 'second' },
    { ...event, event_type: 'future_event', created_at: 'invalid' },
  ])
  expect(Array.from(root.querySelectorAll('h3'), el => el.textContent)).toEqual(['December 21, 2026', 'December 20, 2026', 'Unknown'])
  const articles = Array.from(root.querySelectorAll('article'), el => el.textContent)
  expect(articles).toEqual(['first', 'second', 'Created', 'future_event'].map(text => expect.stringContaining(text)))
  expect(articles[0]).toContain('00:08:39')
  expect(articles[0]).not.toContain('December')
  expect(articles[3]).toContain('Unknown')
  expect(root.textContent).toContain(en.history.order)
  expect(root.querySelector('[role=status]')?.textContent).toBe(en.history.partial)
})

it('previews shortened assignees outside the disclosure while retaining full values and other fields', () => {
  const before = '019b65c1-1111-2222-3333-444444441de3'
  const after = '019b65ec-1111-2222-3333-4444444444c9'
  const root = render([{ ...event, old_value: JSON.stringify({ assignee: before, notes: 'old' }),
    new_value: JSON.stringify({ assignee: after, notes: 'new\nline' }) }], 'ru')
  const details = root.querySelector('details')!
  expect(details.open).toBe(false)
  expect(root.querySelector('strong')?.textContent).toContain('Смена исполнителя')
  expect(root.querySelector('article > p')?.textContent).toBe('019b65c…1de3 → 019b65e…44c9')
  expect(details.querySelector('summary')?.textContent).toContain('Было и стало · 2')
  details.querySelector('summary')!.click()
  expect(details.open).toBe(true)
  expect(Array.from(details.querySelectorAll('dt'), el => el.textContent)).toEqual(['Было', 'Стало', 'Было', 'Стало'])
  expect(Array.from(details.querySelectorAll('dd'), el => el.textContent)).toEqual([before, after, 'old', 'new\nline'])
})

it('distinguishes missing from cleared and expands colliding assignee labels', () => {
  const before = '019b65c1-1111-2222-3333-444444441de3'
  const after = '019b65c2-1111-2222-3333-444444441de3'
  const root = render([
    { ...event, new_value: '{"assignee":null}' },
    { ...event, old_value: JSON.stringify({ assignee: before }), new_value: JSON.stringify({ assignee: after }) },
  ])
  expect(Array.from(root.querySelectorAll('article > p'), el => el.textContent)).toEqual(['Unknown → Empty', `${before} → ${after}`])
})
