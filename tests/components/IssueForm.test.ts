import { afterEach, expect, it, vi } from 'vitest'
import { computed, createApp, h, nextTick, reactive, ref, watch, type App } from 'vue'
import { createI18n, useI18n } from 'vue-i18n'
import IssueForm from '~/components/details/IssueForm.vue'
import type { Issue } from '~/types/issue'
import en from '../../i18n/locales/en.json'
import ru from '../../i18n/locales/ru.json'

vi.mock('~/composables/useIssueTypes', () => ({ useIssueTypes: () => ({ issueTypes: ['task'] }) }))
vi.mock('~/composables/useStatuses', () => ({ useStatuses: () => ({ statuses: [], getMeta: vi.fn() }) }))
vi.mock('~/components/ui/select', () => ({
  Select: (props: { modelValue: string; 'onUpdate:modelValue': (value: string) => void }) => h('input', {
    value: props.modelValue, onChange: (event: Event) => props['onUpdate:modelValue']((event.target as HTMLInputElement).value),
  }),
  SelectTrigger: 'span', SelectValue: 'span', SelectContent: 'span', SelectItem: 'span',
}))
vi.mock('~/components/ui/scroll-area', () => ({ ScrollArea: 'div' }))

let app: App
afterEach(() => {
  app.unmount()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('keeps the draft and binds each confirmation to the latest assignment, not the draft assignee', async () => {
  for (const [name, value] of Object.entries({ computed, reactive, ref, watch, useI18n,
    useBeadsPath: () => ({ beadsPath: ref('/test') }), useNotification: () => ({ notify: vi.fn() }) })) vi.stubGlobal(name, value)
  const issue = ref<Issue>({ id: 'a-1', title: 'Original', type: 'task', priority: 'p2', status: 'open',
    description: '', labels: [], comments: [], createdAt: '', updatedAt: '' })
  const saveError = ref('')
  const onSave = vi.fn()
  app = createApp(() => h(IssueForm, { issue: issue.value, saveError: saveError.value, onSave }))
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en, ru } }))
  app.mount(document.body.appendChild(document.createElement('div')))
  const title = document.querySelector<HTMLInputElement>('#title')!
  title.value = 'Draft'
  title.dispatchEvent(new Event('input'))
  const status = document.querySelectorAll('input')[1]!
  status.value = 'deferred'
  status.dispatchEvent(new Event('change'))
  await nextTick()
  const submit = () => document.querySelector('form')!.dispatchEvent(new Event('submit'))
  submit()
  expect(onSave).toHaveBeenCalledWith({ title: 'Draft', status: 'deferred', expectedClaim: { status: 'open', assignee: '' } })
  issue.value = { ...issue.value, status: 'in_progress', assignee: 'Alice' }
  saveError.value = en.dates.claimChanged
  await nextTick()
  expect(title.value).toBe('Draft')
  expect(document.body.textContent).toContain(en.dates.claim)
  expect(document.body.textContent).toContain('Alice')
  issue.value.assignee = 'Bob'
  await nextTick()
  expect(document.body.textContent).toContain('Bob')
  submit()
  expect(onSave).toHaveBeenCalledTimes(1)
  const confirm = [...document.querySelectorAll('button')].find(button => button.textContent?.trim() === en.common.confirm)!
  confirm.click()
  expect(onSave).toHaveBeenLastCalledWith({ title: 'Draft', status: 'deferred', expectedClaim: { status: 'in_progress', assignee: 'Bob' } })
  saveError.value = en.dates.claimUnverified
  await nextTick()
  expect(title.value).toBe('Draft')
  submit()
  expect(onSave).toHaveBeenCalledTimes(2)
})
