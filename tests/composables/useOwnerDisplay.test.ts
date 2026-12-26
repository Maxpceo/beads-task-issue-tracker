import { createApp, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { provideOwnerDisplay } from '~/composables/useOwnerDisplay'
import { groupOwners } from '~/utils/owners'
import type { Issue } from '~/types/issue'

it('re-evaluates task claims on one deadline timer and after wake without any reads', async () => {
  vi.useFakeTimers()
  const start = Date.parse('2026-02-01T10:00:00Z')
  vi.setSystemTime(start)
  const rows = ref([100, 200].map(ms => ({ assignee: 'alice', leaseExpiresAt: new Date(start + ms).toISOString() } as Issue)))
  const app = createApp({
    setup() {
      const now = provideOwnerDisplay(rows, ref([]), ref(null), ref(undefined))
      return () => String(groupOwners(rows.value, now.value)[0]?.expired)
    },
  })
  const host = document.createElement('div')
  try {
    app.mount(host)
    expect(host.textContent).toBe('0')
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(100)
    expect(host.textContent).toBe('1')
    vi.setSystemTime(start + 300)
    window.dispatchEvent(new Event('focus'))
    await nextTick()
    expect(host.textContent).toBe('2')
    expect(vi.getTimerCount()).toBe(1) // Local midnight remains scheduled.
  } finally {
    app.unmount()
    vi.useRealTimers()
  }
})

it('shares the claim timer with due and return instants and reschedules an external move', async () => {
  vi.useFakeTimers()
  const start = Date.parse('2026-03-01T10:00:00Z')
  vi.setSystemTime(start)
  const at = (ms: number) => new Date(start + ms).toISOString()
  const rows = ref([{ dueAt: at(20), deferUntil: at(40), leaseExpiresAt: at(60) } as Issue])
  const app = createApp({
    setup() {
      const now = provideOwnerDisplay(rows, ref([]), ref(null), ref(undefined))
      return () => String(now.value - start)
    },
  })
  const host = document.createElement('div')
  try {
    app.mount(host)
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(21)
    expect(host.textContent).toBe('21')
    rows.value[0]!.dueAt = at(30)
    await nextTick()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(10)
    expect(host.textContent).toBe('31')
    await vi.advanceTimersByTimeAsync(9)
    expect(host.textContent).toBe('40')
    await vi.advanceTimersByTimeAsync(20)
    expect(host.textContent).toBe('60')
    expect(vi.getTimerCount()).toBe(1) // Local midnight remains scheduled.
  } finally {
    app.unmount()
    vi.useRealTimers()
  }
})
