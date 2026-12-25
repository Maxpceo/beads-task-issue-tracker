import type { Issue } from '~/types/issue'

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

/** Never use the shortened display value as an identity. Expand collisions. */
export function ownerLabels(names: Iterable<string>) {
  const labels = new Map<string, string>()
  const used = new Map<string, string>()
  for (const name of new Set(names)) {
    const label = uuid.test(name) ? `${name.slice(0, 7)}…${name.slice(-4)}` : name
    const other = used.get(label)
    if (other) labels.set(other, other)
    labels.set(name, other ? name : label)
    used.set(label, name)
  }
  return labels
}

/** bd emits absolute RFC 3339 timestamps; do not infer missing dates or offsets. */
export function claimTime(value?: string | null) {
  if (!value || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) return null
  // Validate the calendar day before applying the offset: Date.parse rolls Feb 30 into March.
  const day = value.slice(0, 10)
  const date = new Date(`${day}T00:00:00Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

export function leaseState(issue: Issue, now: number) {
  const end = claimTime(issue.leaseExpiresAt)
  return end === null ? 'unknown' : end <= now ? 'expired' : 'until'
}

/** Summarize assignments and claims for non-closed issues only. */
export function groupOwners(rows: Issue[], now: number) {
  const groups = new Map<string, { name: string; total: number; expired: number; unknown: number }>()
  for (const row of rows) {
    if (row.status === 'closed') continue
    const name = row.assignee
    if (!name?.trim()) continue
    const group = groups.get(name) ?? { name, total: 0, expired: 0, unknown: 0 }
    group.total++
    const state = leaseState(row, now)
    if (state !== 'until') group[state]++
    groups.set(name, group)
  }
  return [...groups.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
}
