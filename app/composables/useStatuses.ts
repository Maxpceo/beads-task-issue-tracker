import { shallowRef, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { logFrontend } from '~/utils/bd-api'
import { useBeadsPath } from '~/composables/useBeadsPath'
import { useCliClient } from '~/composables/useCliClient'

export interface StatusMeta {
  name: string
  label: string
  category: 'active' | 'wip' | 'frozen' | 'done'
  icon?: string
  isBuiltIn: boolean
}

interface BdStatusEntry {
  name: string
  category: StatusMeta['category']
  icon?: string
  description?: string
}

interface BdStatusesResponse {
  built_in_statuses: BdStatusEntry[]
  custom_statuses: BdStatusEntry[]
}

function toStatusMeta(entry: BdStatusEntry, isBuiltIn: boolean): StatusMeta {
  if (!entry.name.trim() || !['active', 'wip', 'frozen', 'done'].includes(entry.category)) {
    throw new Error(`Invalid status: ${entry.name}:${entry.category}`)
  }
  return {
    name: entry.name,
    label: entry.name.toUpperCase().replace(/_/g, ' '),
    category: entry.category,
    icon: entry.icon || undefined,
    isBuiltIn,
  }
}

// Built-in fallback used when the Tauri command is unavailable (cold-start)
// Категории должны соответствовать выводу `bd statuses`
export const BUILTIN_FALLBACK: StatusMeta[] = [
  { name: 'open', label: 'OPEN', category: 'active', isBuiltIn: true },
  { name: 'in_progress', label: 'IN PROGRESS', category: 'wip', isBuiltIn: true },
  { name: 'blocked', label: 'BLOCKED', category: 'wip', isBuiltIn: true },
  { name: 'closed', label: 'CLOSED', category: 'done', isBuiltIn: true },
  { name: 'deferred', label: 'DEFERRED', category: 'frozen', isBuiltIn: true },
  { name: 'pinned', label: 'PINNED', category: 'frozen', isBuiltIn: true },
  { name: 'hooked', label: 'HOOKED', category: 'wip', isBuiltIn: true },
]

const { beadsPath } = useBeadsPath()
const statuses = shallowRef(BUILTIN_FALLBACK)
const statusLoadFailed = shallowRef(false)
let generation = 0

async function refresh() {
  const path = beadsPath.value
  const request = ++generation
  statuses.value = BUILTIN_FALLBACK
  statusLoadFailed.value = false
  try {
    const cwd = path && path !== '.' ? path : undefined
    const response = await invoke<BdStatusesResponse>('bd_statuses', { options: { cwd } })
    if (request !== generation) return
    if (!response.built_in_statuses.length) throw new Error('Empty built-in status catalog')
    statuses.value = [
      ...response.built_in_statuses.map(s => toStatusMeta(s, true)),
      ...response.custom_statuses.map(s => toStatusMeta(s, false)),
    ]
  } catch (error) {
    if (request !== generation) return
    statusLoadFailed.value = true
    logFrontend('warn', `[useStatuses] Failed to load statuses for ${path}: ${error}`).catch(() => {})
  }
}

// Like bd types, a catalog belongs to the active project and CLI, not just a path.
if (import.meta.client) {
  const { cliBinary } = useCliClient()
  watch([beadsPath, cliBinary], refresh, { immediate: true, flush: 'sync' })
}

/** Shared by the editor, filters, badges and dashboard. */
export function useStatuses() {
  const getMeta = (name: string) => statuses.value.find(s => s.name === name)
  return { statuses, statusLoadFailed, getMeta, refresh }
}
