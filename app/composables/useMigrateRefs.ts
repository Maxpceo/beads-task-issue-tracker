import { bdCheckRefsMigration, bdMigrateRefs, logFrontend } from '~/utils/bd-api'

// Shared state (module-level so it persists across component re-renders)
const needsMigration = ref(false)
const affectedProject = ref<string | null>(null)
const refCount = ref(0)
const folderCount = ref(0)
const isMigrating = ref(false)
const migrateError = ref<string | null>(null)

export function useMigrateRefs() {
  const { t } = useI18n()
  const { clearCache } = useAttachments()
  const { beadsPath } = useBeadsPath()

  function migrationFailure(error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    const conflict = 'Conflicting attachment folder: '
    if (message.startsWith(conflict)) {
      return t('page.dialogs.attachmentRefs.conflict', { path: message.slice(conflict.length) })
    }
    switch (message) {
      case 'Invalid attachment migration marker': return t('page.dialogs.attachmentRefs.invalidMarker')
      case 'Invalid attachment folder name': return t('page.dialogs.attachmentRefs.invalidFolder')
      case 'No pending attachment migration': return t('page.dialogs.attachmentRefs.noPending')
      case 'Cannot migrate attachment references in a redirected project': return t('page.dialogs.attachmentRefs.redirected')
      case 'Unknown Beads project path': return t('page.dialogs.attachmentRefs.unknownProject')
      default: return message || t('page.dialogs.attachmentRefs.failed')
    }
  }

  // Check if the current project needs attachment refs migration
  const checkProject = async (projectPath?: string): Promise<boolean> => {
    const path = projectPath || beadsPath.value
    try {
      const status = await bdCheckRefsMigration(path)
      if (path === beadsPath.value && status.needsMigration) {
        affectedProject.value = path
        needsMigration.value = true
        refCount.value = status.refCount
        folderCount.value = status.folderCount
        migrateError.value = null
        return true
      }
    } catch (e) {
      if (path !== beadsPath.value) return false
      affectedProject.value = null
      migrateError.value = migrationFailure(e)
      needsMigration.value = true
    }
    return false
  }

  // Perform the migration
  const migrate = async (projectPath?: string): Promise<boolean> => {
    const path = projectPath || affectedProject.value
    if (!path || path !== beadsPath.value || path !== affectedProject.value) return false
    isMigrating.value = true
    migrateError.value = null

    try {
      const result = await bdMigrateRefs(path)

      if (path !== affectedProject.value || path !== beadsPath.value) return false
      if (result.success) {
        affectedProject.value = null
        needsMigration.value = false
        refCount.value = 0
        return true
      } else {
        migrateError.value = t('page.dialogs.attachmentRefs.failed')
        return false
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      logFrontend('error', '[useMigrateRefs] migrate error: ' + msg).catch(() => {})
      if (path !== affectedProject.value || path !== beadsPath.value) return false
      migrateError.value = migrationFailure(e)
      return false
    } finally {
      clearCache()
      isMigrating.value = false
    }
  }

  // Dismiss the migration dialog without migrating
  const dismiss = () => {
    affectedProject.value = null
    needsMigration.value = false
    refCount.value = 0
    folderCount.value = 0
    migrateError.value = null
  }

  return {
    needsMigration: readonly(needsMigration),
    refCount: readonly(refCount),
    folderCount: readonly(folderCount),
    affectedProject: readonly(affectedProject),
    isMigrating: readonly(isMigrating),
    migrateError: readonly(migrateError),
    checkProject,
    migrate,
    dismiss,
  }
}
