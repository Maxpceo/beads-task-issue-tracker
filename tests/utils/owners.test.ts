import { describe, expect, it } from 'vitest'
import type { Issue } from '~/types/issue'
import { claimTime, groupOwners, leaseState, ownerLabels } from '~/utils/owners'

const a = '019b65ec-4417-7e55-a628-2848ba0544c9'
const b = '019b65ec-4417-7e55-a628-2848ba0544d9'
const row = (assignee: string, leaseExpiresAt?: string) => ({ assignee, leaseExpiresAt } as Issue)

describe('owners', () => {
  it('distinguishes UUIDs even if both compact ends match', () => {
    const c = a.replace('4417', '9999')
    const labels = ownerLabels([a, b, c, 'Мария'])
    expect(new Set(labels.values()).size).toBe(4)
    expect(labels.get('Мария')).toBe('Мария')
    expect(labels.get(b)).toContain('…')
  })

  it('rejects calendar and time rollover before applying a timezone offset', () => {
    for (const invalid of ['2025-02-29T12:00:00Z', '2024-02-30T12:00:00+05:00', '2026-04-31T23:59:59Z',
      '2026-01-01T24:00:00Z', '2026-01-01T12:60:00Z', '2026-01-01T12:00:00+24:00']) {
      expect(claimTime(invalid)).toBeNull()
      expect(leaseState(row(a, invalid), Date.now())).toBe('unknown')
    }
    expect(claimTime('2024-02-29T00:00:00.500+05:00')).toBe(Date.parse('2024-02-28T19:00:00.500Z'))
  })

  it('counts expiration per task at the boundary, not per session', () => {
    const now = Date.parse('2026-02-01T10:00:00Z')
    const rows = [row(a, '2026-02-01T12:00:00+02:00'), row(a, '2026-02-01T10:01:00Z'), row(b), row(' ')]
    expect(leaseState(rows[0]!, now - 1)).toBe('until')
    expect(groupOwners(rows, now)).toEqual([
      { name: a, total: 2, expired: 1, unknown: 0 },
      { name: b, total: 1, expired: 0, unknown: 1 },
    ])
    for (const value of ['invalid', '2026-01-02', '', null]) expect(claimTime(value)).toBeNull()
  })
})
