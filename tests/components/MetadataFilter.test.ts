import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import { createI18n } from 'vue-i18n'
import MetadataFilter from '~/components/issues/MetadataFilter.vue'
import { indexMetadata, type MetadataCondition } from '~/utils/metadata'
import en from '../../i18n/locales/en.json'
import ru from '../../i18n/locales/ru.json'

let app: App
const button = (text: string) => [...document.querySelectorAll('button')].find(el => el.textContent?.trim() === text)!
async function click(text: string) {
  button(text).click()
  await nextTick()
}
async function change(el: HTMLInputElement | HTMLSelectElement, value: string) {
  el.value = value
  el.dispatchEvent(new Event(el instanceof HTMLInputElement ? 'input' : 'change', { bubbles: true }))
  await nextTick()
}
function mount() {
  const conditions = ref<MetadataCondition[]>([])
  const error = ref('')
  const schemaWarning = ref(false)
  const draft = ref<MetadataCondition[] | null>(null)
  const index = indexMetadata([{ id: '1', metadata: '{"branch":"a","stage":"review"}' }, { id: '2', metadata: '{"branch":"abc"}' }])
  app = createApp(() => schemaWarning.value ? null : h(MetadataFilter, {
    draft: draft.value, 'onUpdate:draft': value => { draft.value = value },
    modelValue: conditions.value, 'onUpdate:modelValue': value => { conditions.value = value },
    total: 0, getIndex: () => index, incomplete: !!error.value, error: error.value,
  }))
  app.use(createI18n({ legacy: false, locale: 'en', messages: { en, ru } }))
  app.mount(document.body.appendChild(document.createElement('div')))
  return { conditions, error, schemaWarning, draft }
}
afterEach(() => {
  app.unmount()
  document.body.replaceChildren()
})

describe('MetadataFilter', () => {
  it('previews locally, preserves a draft on failure, applies and removes conditions', async () => {
    const { conditions, error } = mount()
    await click('Metadata')
    expect(document.body.textContent).toContain('Before other filters: 2 of 2')
    await change(document.querySelectorAll('select')[1]!, 'equals')
    expect(button('Apply').disabled).toBe(true)
    const input = document.querySelector('input')!
    await change(input, 'a')
    expect(document.body.textContent).toContain('Before other filters: 1 of 2')
    expect([...document.querySelectorAll('datalist option')].map(o => o.getAttribute('value'))).toEqual(['a', 'abc'])
    await click('Add condition')
    expect(conditions.value).toEqual([])
    error.value = 'read failed'
    await nextTick()
    expect(document.body.textContent).toContain('read failed')
    expect(document.body.textContent).not.toContain('Before other filters')
    expect(input.value).toBe('a')
    await click('Apply')
    expect(conditions.value).toEqual([{ key: 'branch', value: 'a' }, { key: 'stage' }])
    expect(document.body.textContent).not.toContain('Found: 0')
    error.value = ''
    await nextTick()
    expect(document.body.textContent).toContain('Found: 0')
    document.querySelector<HTMLButtonElement>('[aria-label="Remove condition: stage"]')!.click()
    await nextTick()
    expect(conditions.value).toEqual([{ key: 'branch', value: 'a' }])
    await click('Reset conditions')
    expect(conditions.value).toEqual([])
  })

  it('restores a draft after a schema refusal unmounts the list, but drops it on cancellation', async () => {
    const { schemaWarning, draft, conditions } = mount()
    await click('Metadata')
    await change(document.querySelectorAll('select')[1]!, 'equals')
    await change(document.querySelector('input')!, 'unsaved')
    schemaWarning.value = true
    await nextTick()
    expect(document.querySelector('input')).toBeNull()
    schemaWarning.value = false
    await nextTick()
    expect(document.querySelector('input')?.value).toBe('unsaved')
    await click('Cancel')
    expect(draft.value).toBeNull()
    expect(conditions.value).toEqual([])
  })

  it('cancels without applying', async () => {
    const { conditions } = mount()
    await click('Metadata')
    await click('Cancel')
    expect(conditions.value).toEqual([])
  })
})
