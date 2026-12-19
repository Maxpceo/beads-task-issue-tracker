import { computed, shallowRef, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { useBeadsPath } from '~/composables/useBeadsPath'
import { useCliClient } from '~/composables/useCliClient'
import { isSystemIssueType, LEGACY_ISSUE_TYPES, type IssueType } from '~/types/issue'
import { logFrontend } from '~/utils/bd-api'

interface BdTypesResponse {
  core_types: { name: string }[]
  system_types: { name: string }[]
  custom_types?: string[]
}

const projectTypes = shallowRef<readonly IssueType[]>(LEGACY_ISSUE_TYPES)

// One request per active project, shared by the editor and both filters.
if (import.meta.client) {
  const { beadsPath } = useBeadsPath()
  const { cliBinary } = useCliClient()
  watch([beadsPath, cliBinary], async ([path], _, onCleanup) => {
    projectTypes.value = LEGACY_ISSUE_TYPES
    let stale = false
    onCleanup(() => { stale = true })
    try {
      const cwd = path && path !== '.' ? path : undefined
      const response = await invoke<BdTypesResponse>('bd_types', { options: { cwd } })
      if (stale) return
      const names = [
        ...response.core_types.map(type => type.name),
        ...response.system_types.map(type => type.name),
        ...(response.custom_types ?? []),
      ]
      if (!names.length || names.some(name => !name.trim())) throw new Error('Empty issue type catalog or name')
      projectTypes.value = [...new Set(names)]
    } catch (error) {
      logFrontend('warn', `[useIssueTypes] Using legacy types for ${path}: ${error}`).catch(() => {})
    }
  }, { immediate: true, flush: 'sync' })
}

/** An unlisted current type belongs only to its own editor, never to the project catalog. */
export function useIssueTypes(currentType?: () => IssueType | undefined) {
  const issueTypes = computed(() => {
    const names = projectTypes.value
    const current = currentType?.()
    return current && !names.includes(current) ? [...names, current] : names
  })
  const creatableTypes = computed(() => projectTypes.value.filter(type => !isSystemIssueType(type)))
  return { issueTypes, creatableTypes }
}
