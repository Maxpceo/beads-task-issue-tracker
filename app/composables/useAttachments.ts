import { invoke } from '@tauri-apps/api/core'

export interface AttachmentFile {
  filename: string
  fileType: string   // "image" or "markdown"
  path: string       // absolute path
  modified: number   // mtime epoch seconds
}

/** Extract both folder names from the backend conflict without translating issue IDs. */
export function attachmentFolderConflict(error: unknown) {
  const match = /^Conflicting attachment folders: (.+) and (.+)$/.exec(error instanceof Error ? error.message : String(error))
  return match ? { full: match[1]!, short: match[2]! } : null
}

// In-memory cache per issue
const cache = new Map<string, AttachmentFile[]>()

let cacheGeneration = 0

export function useAttachments() {
  const { beadsPath } = useBeadsPath()

  async function listAttachments(issueId: string): Promise<{ images: AttachmentFile[], markdown: AttachmentFile[] }> {
    const cacheKey = `${beadsPath.value}:${issueId}`
    let files = cache.get(cacheKey)

    if (!files) {
      const generation = cacheGeneration
      files = await invoke<AttachmentFile[]>('list_attachments', {
        projectPath: beadsPath.value || '.',
        issueId,
      })
      if (generation === cacheGeneration) cache.set(cacheKey, files)
    }

    return {
      images: files.filter(f => f.fileType === 'image'),
      markdown: files.filter(f => f.fileType === 'markdown'),
    }
  }

  async function deleteAttachment(issueId: string, filename: string): Promise<void> {
    await invoke('delete_attachment', {
      projectPath: beadsPath.value || '.',
      issueId,
      filename,
    })
    clearCache(issueId)
  }

  function clearCache(issueId?: string) {
    cacheGeneration++
    if (issueId) {
      cache.delete(`${beadsPath.value}:${issueId}`)
    } else {
      cache.clear()
    }
  }

  return {
    listAttachments,
    deleteAttachment,
    clearCache,
  }
}
