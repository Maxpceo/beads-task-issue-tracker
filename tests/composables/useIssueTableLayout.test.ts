import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useIssueTableLayout, useTablePreferences } from '~/composables/useIssueTableLayout'
import { reloadProjectStorage } from '~/composables/useProjectStorage'
import { hashPath } from '~/utils/hash'

vi.mock('@vueuse/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  useElementSize: () => ({ width: ref(1400) }),
}))

const columns = ['id', 'title', 'status'].map(id => ({ id, label: id, visible: true, sortable: true }))
const pointer = (clientX: number, type = 'pointermove') => ({
  currentTarget: { setPointerCapture: vi.fn() }, pointerId: 1, button: 0, clientX, type,
}) as unknown as PointerEvent

function project(path: string) {
  localStorage.setItem('beads:path', JSON.stringify(path))
  reloadProjectStorage()
}

let scope: ReturnType<typeof effectScope>
function setup() {
  return scope.run(() => useIssueTableLayout(ref(columns), ref(false)))!
}

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
  project('/a')
  scope = effectScope()
  const prefs = useTablePreferences()
  prefs.resetWidths()
  prefs.titleLines.value = 2
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

describe('issue table sizing', () => {
  it('keeps the right divider under the pointer in a wide viewport and accounts for scrolling', () => {
    const multi = ref(false)
    const table = scope.run(() => useIssueTableLayout(ref(columns), multi))!
    const initial = table.layout.value.sizes.title!
    expect(table.layout.value.total).toBe(1400)
    multi.value = true
    expect(table.layout.value.sizes.title).toBe(initial - 40)
    const el = document.createElement('div')
    Object.defineProperties(el, { scrollWidth: { value: 1400 }, clientWidth: { value: 900 } })
    table.viewport.value = el
    table.startResize(pointer(500), 'status')
    el.scrollLeft = 30
    table.moveResize(pointer(520))
    expect(table.layout.value.total).toBe(1450)
    expect(table.layout.value.sizes.title).toBe(initial - 40)
  })

  it('previews changes, clamps widths and only commits on pointer up', () => {
    const table = setup()
    const { widths } = useTablePreferences()
    const initial = table.layout.value.sizes.title!
    table.startResize(pointer(50), 'title')
    table.moveResize(pointer(80))
    expect(table.layout.value.sizes.title).toBe(initial + 30)
    expect(widths.value).toEqual({})
    table.endResize(pointer(80, 'pointercancel'))
    expect(table.layout.value.sizes.title).toBe(initial)
    table.startResize(pointer(100), 'title')
    table.endResize(pointer(-initial, 'pointerup'))
    expect(widths.value).toEqual({ title: table.minWidth('title') })
  })

  it('keeps widths and line limits per project, discarding a drag on switch', async () => {
    const table = setup()
    const { widths, titleLines, resetWidths } = useTablePreferences()
    const initial = table.layout.value.sizes.status!
    table.resizeKey(new KeyboardEvent('keydown', { key: 'ArrowRight' }), 'status')
    titleLines.value = 1
    await nextTick()
    expect(JSON.parse(localStorage.getItem(`beads:proj:${hashPath('/a')}:columnWidths`)!)).toEqual({ status: initial + 10 })
    table.startResize(pointer(50), 'title')
    project('/b')
    table.endResize(pointer(150, 'pointerup'))
    expect(widths.value).toEqual({})
    expect(titleLines.value).toBe(2)
    titleLines.value = 0
    await nextTick()
    project('/a')
    expect(titleLines.value).toBe(1)
    expect(table.layout.value.sizes.status).toBe(initial + 10)
    resetWidths()
    expect(table.layout.value.sizes.status).toBe(initial)
    expect(titleLines.value).toBe(1)
  })

  it('fits the header and data cells but not spanning rows and removes the sample', () => {
    const table = setup()
    const wrapper = document.createElement('div')
    wrapper.innerHTML = `<table><thead><tr><th data-column="title">Title<span></span></th></tr></thead>
      <tbody><tr><td colspan="2">Progress</td></tr><tr><td data-column="title">Long task</td></tr></tbody></table>`
    const sampleWidth = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      expect(this.textContent).toBe('TitleLong task')
      return 401
    })
    try {
      table.fit({ currentTarget: wrapper.querySelector('span') } as unknown as Event, 'title')
      expect(table.layout.value.sizes.title).toBe(403)
      expect(wrapper.children).toHaveLength(1)
    } finally {
      sampleWidth.mockRestore()
    }
  })
})
