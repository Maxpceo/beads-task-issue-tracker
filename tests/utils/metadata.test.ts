import { describe, expect, it } from 'vitest'
import { indexMetadata, matchesMetadata, metadataValues, type MetadataCondition } from '~/utils/metadata'

describe('metadata', () => {
  const rows = [
    { worktree: '', branch: 'feature/a', base_branch: 'main', stage: 'review', value: 2 },
    { branch: 'feature/abc', base_branch: 'main', value: '2' },
    { branch: 'FEATURE/A', stage: 'review', value: true },
    { worktree: false, value: 'true', nested: { path: 1 }, 'literal.dot': 'a' },
  ].map((row, i) => ({ id: String(i), metadata: JSON.stringify(row) }))
  const index = indexMetadata(rows)
  const ids = (...conditions: MetadataCondition[]) => [...index].filter(([, fields]) => matchesMetadata(fields, conditions)).map(([id]) => id)

  it('uses own top-level keys, literal dots and exact case-sensitive values', () => {
    expect(ids({ key: 'worktree' })).toEqual(['0', '3'])
    expect(ids({ key: 'branch', value: 'feature/a' })).toEqual(['0'])
    expect(ids({ key: 'branch', value: ' feature/a' })).toEqual([])
    expect(ids({ key: 'base_branch', value: 'main' }, { key: 'stage', value: 'review' })).toEqual(['0'])
    expect(ids({ key: 'toString' })).toEqual([])
    expect(ids({ key: 'nested.path' })).toEqual([])
    expect(ids({ key: 'literal.dot' })).toEqual(['3'])
  })

  it('compares scalar text like bd and deduplicates suggestions', () => {
    expect(ids({ key: 'value', value: '2' })).toEqual(['0', '1'])
    expect(ids({ key: 'value', value: 'true' })).toEqual(['2', '3'])
    expect(metadataValues(index, 'value')).toEqual(['2', 'true'])
  })

  it.each([undefined, '', 'legacy', 'null', '[1]', '"text"', 'false'])('ignores unusable input %s without dropping rows', metadata => {
    const row = { id: 'a', metadata }
    expect(indexMetadata([row]).get('a')?.size).toBe(0)
    expect(row.metadata).toBe(metadata)
  })
})
