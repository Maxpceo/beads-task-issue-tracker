import { expect, it, vi } from 'vitest'
import { computed, createApp, h, nextTick, ref } from 'vue'
import { createI18n, useI18n } from 'vue-i18n'
import IssueDates from '~/components/details/IssueDates.vue'
import DateSummary from '~/components/issues/DateSummary.vue'
import { provideOwnerDisplay } from '~/composables/useOwnerDisplay'
import type { DateControls } from '~/composables/useIssueDates'
import type { Issue } from '~/types/issue'
import en from '../../i18n/locales/en.json'
import ru from '../../i18n/locales/ru.json'

it('shares compact deadlines, full accessible timestamps and one midnight timer across card and summary', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 21, 23, 59, 59))
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useI18n', useI18n)
  const issue = {
    status: 'open', dueAt: new Date(2026, 11, 21, 18).toISOString(),
    deferUntil: new Date(2026, 11, 22, 16, 30).toISOString(),
  } as Issue
  const controls = { state: {} } as DateControls
  const root = document.createElement('div')
  const i18n = createI18n({ legacy: false, locale: 'ru', messages: { en, ru } })
  const app = createApp({
    setup() {
      provideOwnerDisplay(ref([issue]), ref([]), ref(issue), ref(undefined))
      return () => [h(IssueDates, { issue, controls }), h(DateSummary, { issue })]
    },
  })
  try {
    app.use(i18n)
    app.mount(root)
    const labels = () => Array.from(root.querySelectorAll('time'), time => time.textContent)
    expect(labels()).toEqual(['Сегодня, 18:00', 'Завтра, 16:30', 'Сегодня, 18:00', 'Завтра, 16:30'])
    for (const time of root.querySelectorAll('time')) {
      expect(time.title).toContain('2026')
      expect(time.getAttribute('aria-label')).toBe(time.title)
    }
    expect(root.textContent?.match(/UTC/g)).toHaveLength(1)
    expect(root.querySelector('button[aria-label="Изменить срок"]')?.textContent).toBe('Изменить')
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(labels()).toEqual(['21 дек., 18:00', 'Сегодня, 16:30', '21 дек., 18:00', 'Сегодня, 16:30'])
    i18n.global.locale.value = 'en'
    await nextTick()
    expect(labels()).toEqual(['Dec 21, 18:00', 'Today, 16:30', 'Dec 21, 18:00', 'Today, 16:30'])
    expect(root.querySelector('button[aria-label="Change deadline"]')?.textContent).toBe('Change')
  } finally {
    app.unmount()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
