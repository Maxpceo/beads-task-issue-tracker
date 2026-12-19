import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, type Ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { logFrontend } from '~/utils/bd-api'

let beadsPath: Ref<string>
let cliBinary: Ref<string>
vi.mock('~/composables/useCliClient', () => ({ useCliClient: () => ({ cliBinary }) }))
vi.mock('~/composables/useBeadsPath', () => ({ useBeadsPath: () => ({ beadsPath }) }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('~/utils/bd-api', () => ({ logFrontend: vi.fn(async () => {}) }))

const catalog = {
  core_types: [{ name: 'task' }, { name: 'decision' }],
  system_types: [{ name: 'gate' }],
}
const legacy = ['bug', 'task', 'feature', 'epic', 'chore', 'spike', 'story', 'milestone']

describe('useIssueTypes', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    beadsPath = ref('/tmp/project-a')
    cliBinary = ref('bd')
  })

  it('keeps system records in filters and editors but not new issue choices', async () => {
    const system = ['message', 'molecule', 'gate', 'event']
    vi.mocked(invoke).mockResolvedValueOnce({
      ...catalog, system_types: system.map(name => ({ name })), custom_types: ['proposal'],
    })
    const { useIssueTypes } = await import('~/composables/useIssueTypes')
    expect(useIssueTypes().creatableTypes.value).toEqual(['task', 'decision', 'proposal'])
    expect(useIssueTypes().issueTypes.value).toEqual(expect.arrayContaining(system))
    for (const type of system) expect(useIssueTypes(() => type).issueTypes.value).toContain(type)
  })

  it('shares all three groups by name but keeps an unlisted type local to its editor', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ ...catalog, custom_types: ['proposal', 'decision'] })
    const { useIssueTypes } = await import('~/composables/useIssueTypes')
    const current = ref('Unknown-Case')
    const editor = useIssueTypes(() => current.value)
    const filters = useIssueTypes()
    const names = ['task', 'decision', 'gate', 'proposal']
    expect(filters.issueTypes.value).toEqual(names)
    expect(editor.issueTypes.value).toEqual([...names, 'Unknown-Case'])
    current.value = 'proposal'
    expect(editor.issueTypes.value).toEqual(names)
    expect(invoke).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith('bd_types', { options: { cwd: '/tmp/project-a' } })
  })

  it('drops previous choices immediately, accepts missing custom_types and ignores late replies', async () => {
    let finishB!: (response: unknown) => void
    const pending = new Promise(resolve => { finishB = resolve })
    vi.mocked(invoke)
      .mockResolvedValueOnce({ ...catalog, custom_types: ['proposal'] })
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce(catalog)
    const { useIssueTypes } = await import('~/composables/useIssueTypes')
    const { issueTypes } = useIssueTypes()
    expect(issueTypes.value).toContain('proposal')
    beadsPath.value = '/tmp/project-b'
    expect(issueTypes.value).not.toContain('proposal')
    beadsPath.value = '/tmp/project-c'
    await Promise.resolve()
    expect(invoke).toHaveBeenLastCalledWith('bd_types', { options: { cwd: '/tmp/project-c' } })
    expect(issueTypes.value).toEqual(['task', 'decision', 'gate'])
    finishB({ ...catalog, custom_types: ['foreign'] })
    await pending
    expect(issueTypes.value).toEqual(['task', 'decision', 'gate'])
    expect(logFrontend).not.toHaveBeenCalled()
  })

  it('uses the same default cwd as issues and refreshes when switching clients', async () => {
    beadsPath.value = '.'
    vi.mocked(invoke)
      .mockRejectedValueOnce(new Error('unknown command types'))
      .mockResolvedValueOnce({ ...catalog, custom_types: ['proposal'] })
    cliBinary.value = 'br'
    const { useIssueTypes } = await import('~/composables/useIssueTypes')
    const { issueTypes } = useIssueTypes()
    expect(issueTypes.value).toEqual(legacy)
    cliBinary.value = 'bd'
    await Promise.resolve()
    expect(invoke).toHaveBeenLastCalledWith('bd_types', { options: { cwd: undefined } })
    expect(issueTypes.value).toContain('proposal')
  })

  it('warns and uses the legacy eight for an unavailable command without replacing the current type', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('unknown command types'))
    const { useIssueTypes } = await import('~/composables/useIssueTypes')
    expect(useIssueTypes().issueTypes.value).toEqual(legacy)
    expect(useIssueTypes(() => 'decision').issueTypes.value).toEqual([...legacy, 'decision'])
    expect(logFrontend).toHaveBeenCalledWith('warn', expect.stringContaining('unknown command types'))
  })
})
