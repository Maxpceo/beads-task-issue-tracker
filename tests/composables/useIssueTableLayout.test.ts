import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useIssueTableLayout, useTablePreferences } from '~/composables/useIssueTableLayout'
import { reloadProjectStorage } from '~/composables/useProjectStorage'
import { hashPath } from '~/utils/hash'

const viewportWidth = ref(1400)

vi.mock('@vueuse/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  useElementSize: () => ({ width: viewportWidth }),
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
  viewportWidth.value = 1400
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
  prefs.density.value = 'standard'
  prefs.freezeIdentity.value = false
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})


describe('resizing frozen columns', () => {
  it('keeps frozen dividers under the pointer until release, even while scrolling', () => {
    const table = setup()
    const { freezeIdentity, widths } = useTablePreferences()
    widths.value = { title: 1100, status: 500 }
    freezeIdentity.value = true
    const el = document.createElement('div')
    el.scrollLeft = 100
    table.viewport.value = el
    table.startResize(pointer(500), 'title')
    el.scrollLeft = 150
    table.moveResize(pointer(620))
    expect(table.layout.value.sizes.title).toBe(1220)
    expect(table.layout.value.frozen.title).toBe(`${table.layout.value.sizes.id}px`)
    table.endResize(pointer(620, 'pointerup'))
    expect(table.layout.value.frozen.title).toBeUndefined()
    expect(widths.value.title).toBe(1220)
  })
})

describe('issue table display settings', () => {
  it('stores density and freezing independently for each project', async () => {
    const { density, freezeIdentity, resetWidths } = useTablePreferences()
    density.value = 'compact'
    freezeIdentity.value = true
    resetWidths()
    await nextTick()
    project('/b')
    expect(density.value).toBe('standard')
    expect(freezeIdentity.value).toBe(false)
    density.value = 'spacious'
    await nextTick()
    project('/a')
    expect(density.value).toBe('compact')
    expect(freezeIdentity.value).toBe(true)
  })

  it('pins visible identity columns at their real offsets without changing saved order', () => {
    const enabled = ref([...columns].reverse())
    const multi = ref(false)
    const table = scope.run(() => useIssueTableLayout(enabled, multi))!
    const { freezeIdentity, widths } = useTablePreferences()
    widths.value = { id: 150, title: 400, status: 1200 }
    expect(table.layout.value.frozen).toEqual({})
    freezeIdentity.value = true
    expect(table.displayColumns.value.map(c => c.id)).toEqual(['id', 'title', 'status'])
    expect(table.layout.value.frozen).toEqual({ id: '0px', title: '150px' })
    multi.value = true
    widths.value = { ...widths.value, id: 180 }
    expect(table.layout.value.frozen).toEqual({ selection: '0px', id: '40px', title: '220px' })
    enabled.value = enabled.value.filter(c => c.id !== 'id')
    expect(table.layout.value.frozen).toEqual({ selection: '0px', title: '40px' })
    freezeIdentity.value = false
    expect(table.displayColumns.value.map(c => c.id)).toEqual(['status', 'title'])
    expect(table.layout.value.frozen).toEqual({})
  })

  it('leaves room for scrolling and restores the frozen title when it fits again', () => {
    const table = setup()
    const { freezeIdentity, widths } = useTablePreferences()
    freezeIdentity.value = true
    widths.value = { title: 1300, status: 600 }
    expect(table.layout.value.frozen).toEqual({ id: '0px' })
    widths.value = { title: 820, status: 600 }
    expect(table.layout.value.frozen).toEqual({ id: '0px', title: `${table.layout.value.sizes.id}px` })
  })
})

describe('issue table sizing', () => {
  it('reclaims padding before reducing the title and scrolls only past the minimum', () => {
    const enabled = ref([...columns, { id: 'assignee', label: 'Assignee', visible: true, sortable: true }])
    const multi = ref(false)
    const table = scope.run(() => useIssueTableLayout(enabled, multi))!
    viewportWidth.value = 676
    expect(table.layout.value.sizes).toEqual({ id: 126, title: 280, status: 126, assignee: 144 })
    viewportWidth.value = 660
    expect(table.layout.value.cellPadding).toBe(6)
    expect(table.layout.value.sizes.title).toBe(276)
    viewportWidth.value = 632
    expect(table.layout.value.cellPadding).toBe(4)
    expect(table.layout.value.total).toBe(632)
    expect(table.layout.value.sizes).toEqual({ id: 118, title: 260, status: 118, assignee: 136 })
    multi.value = true
    expect(table.layout.value.sizes.title).toBe(220)
    viewportWidth.value = 340
    expect(table.layout.value.sizes.title).toBe(160)
    expect(table.layout.value.total).toBeGreaterThan(340)
    expect(table.displayColumns.value.map(c => c.id)).toEqual(['id', 'title', 'status', 'assignee'])
    expect(useTablePreferences().widths.value).toEqual({})
    viewportWidth.value = 900
    expect(table.layout.value.total).toBe(900)
    expect(table.layout.value.cellPadding).toBe(8)
  })

  it('reserves a wide saved assignee when calculating compact padding', () => {
    const enabled = ref([...columns, { id: 'assignee', label: 'Assignee', visible: true, sortable: true }])
    const table = scope.run(() => useIssueTableLayout(enabled, ref(false)))!
    viewportWidth.value = 700
    useTablePreferences().widths.value = { assignee: 304 }
    expect(table.layout.value.sizes).toEqual({ id: 118, title: 160, status: 118, assignee: 304 })
    expect(table.layout.value.total).toBe(700)
  })

  it('reserves manual widths on either side of the title and never squeezes a saved title', () => {
    const table = setup()
    const { widths } = useTablePreferences()
    viewportWidth.value = 500
    widths.value = { id: 150, status: 160 }
    expect(table.layout.value.sizes).toEqual({ id: 150, title: 190, status: 160 })
    table.startResize(pointer(200), 'status')
    table.moveResize(pointer(230))
    expect(table.layout.value.sizes.title).toBe(190)
    table.endResize(pointer(230, 'pointerup'))
    expect(table.layout.value.sizes).toEqual({ id: 150, title: 160, status: 190 })
    widths.value = { ...widths.value, title: 280 }
    expect(table.layout.value.total).toBe(620)
    expect(table.layout.value.sizes).toEqual(widths.value)
  })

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
