import { describe, it, expect, vi, beforeAll } from 'vitest'
import { ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { logFrontend } from '~/utils/bd-api'
import { makeDeferred } from '../helpers/deferred'

const beadsPath = ref<string | null>(null)
vi.mock('~/composables/useCliClient', () => ({ useCliClient: () => ({ catalogPath: beadsPath }) }))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

vi.mock('~/utils/bd-api', () => ({
  logFrontend: vi.fn(() => Promise.resolve()),
}))

const plain = { built_in_statuses: [{ name: 'open', category: 'active', icon: '○' }], custom_statuses: [] }
const custom = { ...plain, custom_statuses: ['review', 'acceptance'].map(name => ({ name, category: 'wip' })) }
vi.mocked(invoke).mockResolvedValue(plain)

describe('useStatuses', () => {
  it('shares the active catalog, drops old choices and ignores a late reply on returning to a project', async () => {
    const { useStatuses } = await import('~/composables/useStatuses')
    const { statuses, getMeta, statusLoadFailed } = useStatuses()
    expect(invoke).not.toHaveBeenCalled()
    beadsPath.value = '/tmp/plain'
    await Promise.resolve()
    expect(statusLoadFailed.value).toBe(false)
    expect(getMeta('open')?.icon).toBe('○')
    const late = makeDeferred<unknown>()
    vi.mocked(invoke).mockResolvedValueOnce(custom).mockReturnValueOnce(late.promise)
    beadsPath.value = '/tmp/custom'
    await Promise.resolve()
    expect(invoke).toHaveBeenLastCalledWith('bd_statuses', { options: { cwd: '/tmp/custom' } })
    expect(useStatuses().statuses.value.map(s => s.name)).toEqual(['open', 'review', 'acceptance'])
    expect(getMeta('review')).toMatchObject({ isBuiltIn: false, category: 'wip' })
    beadsPath.value = '/tmp/other'
    expect(getMeta('review')).toBeUndefined()
    beadsPath.value = '/tmp/plain'
    await Promise.resolve()
    late.resolve(custom)
    await late.promise
    expect(statuses.value.map(s => s.name)).toEqual(['open'])
    expect(statusLoadFailed.value).toBe(false)
  })

  it('signals a malformed catalog instead of assigning active, and recovers on a project switch', async () => {
    const { useStatuses } = await import('~/composables/useStatuses')
    const { statusLoadFailed, getMeta, refresh } = useStatuses()
    vi.mocked(invoke).mockResolvedValueOnce({ ...plain, custom_statuses: [{ name: 'review', category: '?' }] })
    await refresh()
    expect(statusLoadFailed.value).toBe(true)
    expect(getMeta('review')).toBeUndefined()
    expect(logFrontend).toHaveBeenCalledWith('warn', expect.stringContaining('review:?'))
    beadsPath.value = '/tmp/other'
    await Promise.resolve()
    expect(statusLoadFailed.value).toBe(false)
    expect(getMeta('open')?.icon).toBe('○')
  })
})

describe('BUILTIN_FALLBACK categories guard', () => {
  let BUILTIN_FALLBACK: Array<{ name: string; category: string; isBuiltIn: boolean; label: string }>

  beforeAll(async () => {
    const mod = await import('~/composables/useStatuses')
    BUILTIN_FALLBACK = mod.BUILTIN_FALLBACK
  })

  it('содержит ровно 7 built-in статусов', () => {
    expect(BUILTIN_FALLBACK).toHaveLength(7)
  })

  it('все isBuiltIn = true', () => {
    expect(BUILTIN_FALLBACK.every(s => s.isBuiltIn)).toBe(true)
  })

  it('open → active', () => {
    const s = BUILTIN_FALLBACK.find(s => s.name === 'open')
    expect(s?.category).toBe('active')
  })

  it('in_progress → wip', () => {
    const s = BUILTIN_FALLBACK.find(s => s.name === 'in_progress')
    expect(s?.category).toBe('wip')
  })

  it('blocked → wip (не active)', () => {
    const s = BUILTIN_FALLBACK.find(s => s.name === 'blocked')
    expect(s?.category).toBe('wip')
  })

  it('deferred → frozen', () => {
    const s = BUILTIN_FALLBACK.find(s => s.name === 'deferred')
    expect(s?.category).toBe('frozen')
  })

  it('closed → done', () => {
    const s = BUILTIN_FALLBACK.find(s => s.name === 'closed')
    expect(s?.category).toBe('done')
  })

  it('pinned → frozen (не active)', () => {
    const s = BUILTIN_FALLBACK.find(s => s.name === 'pinned')
    expect(s?.category).toBe('frozen')
  })

  it('hooked → wip (не active)', () => {
    const s = BUILTIN_FALLBACK.find(s => s.name === 'hooked')
    expect(s?.category).toBe('wip')
  })
})
