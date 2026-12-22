import type { HistoryRows, HistorySources } from '~/types/issue'
import { claimTime } from '~/utils/owners'

function fields(raw?: string): Record<string, unknown> | undefined {
  if (typeof raw !== 'string' || !raw.trimStart().startsWith('{')) return
  try {
    const value = JSON.parse(raw)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch { /* bd also returns plain text */ }
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  return Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, value]) =>
    Object.hasOwn(b, key) && same(value, (b as Record<string, unknown>)[key]))
}

/** Only the patch's own keys are evidence. Undefined denotes an unknown previous value. */
export function historyChanges(event: HistorySources['events']) {
  const before = fields(event.old_value)
  const after = fields(event.new_value)
  if (!after) {
    // A snapshot without a patch is not evidence that the whole issue was cleared.
    if (before) return []
    if (!event.new_value && !event.old_value) return []
    if (event.new_value === event.old_value) return []
    return [{ field: '', before: event.old_value, after: event.new_value }]
  }
  return Object.entries(after).flatMap(([field, value]) => {
    const old = before && Object.hasOwn(before, field) ? before[field] : undefined
    return same(old, value) ? [] : [{ field, before: old, after: value }]
  })
}

function text(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function identity(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : text(value)
}

interface HistoryEntry {
  time: number | null
  actor?: string
  type: string
  note?: string
  changes: ReturnType<typeof historyChanges>
}

/** Preserve source order within a timestamp. An event ID is not a comment ID. */
export function historyFeed(events: HistoryRows<'events'>, comments: HistoryRows<'comments'>) {
  const entries: HistoryEntry[] = []
  const byId = new Map<string, HistoryEntry>()
  let partial = false
  for (const event of events) {
    if (!event || !text(event.event_type)) { partial = true; continue }
    const time = claimTime(text(event.created_at))
    const actor = text(event.actor)
    if (time === null || !actor) partial = true
    if (event.event_type === 'updated' && (typeof event.new_value !== 'string'
      || (!fields(event.new_value) && fields(event.old_value)))) partial = true
    const isComment = ['comment', 'commented', 'comment_added'].includes(event.event_type)
    const payload = isComment ? fields(event.new_value) : undefined
    const entry: HistoryEntry = {
      time, actor, type: isComment ? 'comment' : event.event_type,
      note: text(event.comment) ?? (isComment ? text(payload ? payload.text : event.new_value) : undefined),
      changes: isComment ? [] : historyChanges(event),
    }
    const id = isComment && identity(event.comment_id ?? payload?.comment_id ?? payload?.id)
    if (id && byId.has(id)) continue
    if (id) byId.set(id, entry)
    entries.push(entry)
  }
  for (const comment of comments) {
    if (!comment || typeof comment.text !== 'string') { partial = true; continue }
    const id = identity(comment.id)
    const existing = id && byId.get(id)
    if (existing) { existing.note = comment.text; continue }
    const time = claimTime(text(comment.created_at))
    const actor = text(comment.author)
    if (time === null || !actor || !id) partial = true
    const entry = { time, actor, type: 'comment', note: comment.text, changes: [] }
    entries.push(entry)
    if (id) byId.set(id, entry)
  }
  if (entries.some(entry => entry.type === 'comment' && !text(entry.note))) partial = true
  entries.sort((a, b) => (b.time ?? -Infinity) - (a.time ?? -Infinity))
  return { entries, partial }
}

interface AssignmentPeriod {
  name: string
  start: number | null
  end?: number | null
}

/** bd emits snapshots newest first. Commit order, not timestamp sorting, defines adjacency. */
export function assignmentHistory(rows: HistoryRows<'versions'>) {
  const periods: AssignmentPeriod[] = []
  let previous: AssignmentPeriod | undefined
  let gap = false
  let partial = false
  for (const row of [...rows].reverse()) {
    const issue = row?.Issue
    if (!issue || !text(issue.id) || (issue.assignee !== undefined && typeof issue.assignee !== 'string')) {
      if (previous) previous.end = null
      previous = undefined
      gap = partial = true
      continue
    }
    const time = claimTime(text(row.CommitDate))
    if (time === null) partial = true
    const name = text(issue.assignee)
    if (name !== previous?.name) {
      if (previous) previous.end = time
      previous = name ? { name, start: gap ? null : time } : undefined
      if (previous) periods.push(previous)
    }
    gap = false
  }
  return { periods: periods.reverse(), partial, unique: new Set(periods.map(p => p.name)).size }
}
