import { expect, it, vi } from 'vitest'
import { computed, createApp, h, nextTick, reactive } from 'vue'
import { createI18n, useI18n } from 'vue-i18n'
import DateSummary from '~/components/issues/DateSummary.vue'
import en from '../../i18n/locales/en.json'
import ru from '../../i18n/locales/ru.json'

it('distinguishes overdue, closed and deferred dates by icon and text', async () => {
  const issue = reactive({ status: 'open', dueAt: '2020-01-01T10:00:00Z', deferUntil: null })
  const root = document.createElement('div')
  const app = createApp(() => h(DateSummary, { issue }))
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useI18n', useI18n)
  try {
    app.use(createI18n({ legacy: false, locale: 'en', messages: { en, ru } }))
    app.mount(root)
    expect(root.querySelector('.lucide-clock-alert')).not.toBeNull()
    expect(root.textContent).toContain(en.dates.overdue)
    issue.status = 'closed'
    await nextTick()
    expect(root.querySelector('.lucide-calendar-days')).not.toBeNull()
    expect(root.textContent).not.toContain(en.dates.overdue)
    issue.status = 'deferred'
    await nextTick()
    expect(root.querySelector('.lucide-alarm-clock')).not.toBeNull()
    expect(root.textContent).toContain(en.dates.indefinite)
  } finally {
    app.unmount()
    vi.unstubAllGlobals()
  }
})
