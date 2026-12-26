import type { Issue } from '~/types/issue'
import type { DateAction } from '~/utils/bd-api'
import { claimTime as instant } from '~/utils/owners'

const pad = (n: number) => String(n).padStart(2, '0')

export function localInput(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Reject rolled dates and local times skipped by a DST transition. */
export function offsetTimestamp(input: string | Date) {
  const date = typeof input === 'string' ? new Date(input) : input
  if (!Number.isFinite(date.getTime()) || (typeof input === 'string' && localInput(date) !== input)) return null
  const east = -date.getTimezoneOffset()
  return `${localInput(date)}:${pad(date.getSeconds())}${east < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(east) / 60))}:${pad(Math.abs(east) % 60)}`
}

/** Compact local calendar label and the exact local instant for hover and assistive text. */
export function localDate(value: string | null | undefined, locale: string, now: number, t: (key: string) => string) {
  const time = instant(value)
  if (time === null) return null
  const date = new Date(time)
  const today = new Date(now)
  const tomorrow = new Date(now)
  tomorrow.setDate(today.getDate() + 1)
  const day = date.toDateString() === today.toDateString() ? t('dates.today')
    : date.toDateString() === tomorrow.toDateString() ? t('dates.tomorrow')
    : date.toLocaleDateString(locale, {
      day: 'numeric', month: 'short', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
    })
  return {
    short: `${day}, ${pad(date.getHours())}:${pad(date.getMinutes())}`,
    full: date.toLocaleString(locale, {
      day: 'numeric', month: 'long', year: 'numeric', hourCycle: 'h23',
      hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'shortOffset',
    }),
  }
}

/** Use the system zone and its current offset, including fractional hours and DST. */
export function localZone(now: number) {
  const formatter = new Intl.DateTimeFormat('en', { timeZoneName: 'short' })
  const zone = formatter.resolvedOptions().timeZone
  const short = formatter.formatToParts(now).find(part => part.type === 'timeZoneName')?.value
  const name = zone === 'Asia/Yekaterinburg' ? 'YEKT' : short && !short.startsWith('GMT') ? short : zone
  const east = -new Date(now).getTimezoneOffset()
  const minutes = Math.abs(east) % 60
  const offset = `UTC${east < 0 ? '-' : '+'}${Math.floor(Math.abs(east) / 60)}${minutes ? ':' + pad(minutes) : ''}`
  return name === 'UTC' ? 'UTC' : `${name} · ${offset}`
}

export function isOverdue(row: Pick<Issue, 'status' | 'dueAt'>, now: number) {
  return row.status !== 'closed' && row.status !== 'tombstone' && (instant(row.dueAt) ?? Infinity) < now
}

/** Input has already passed dashboard exclusions, but not user filters or pagination. */
export function overdueSelection(rows: Issue[], now: number) {
  const ids = new Set<string>()
  let partial = false
  for (const row of rows) {
    if (row.dueAt !== null && instant(row.dueAt) === null) partial = true
    if (isOverdue(row, now)) ids.add(row.id)
  }
  return { ids, partial }
}

export function losesClaim(status: string | undefined, next: string | undefined) {
  return status === 'in_progress' && next === 'deferred'
}

export function dateWarnings(issue: Issue, action: DateAction) {
  const due = instant(action.kind === 'due' ? action.at : issue.dueAt)
  const wake = instant(action.kind === 'defer' ? action.at : issue.deferUntil)
  return {
    conflict: (action.kind === 'due' || action.kind === 'defer') && due !== null && wake !== null && wake >= due,
    claim: (action.kind === 'defer' || action.kind === 'indefinite') && losesClaim(issue.status, 'deferred'),
  }
}

export function confirmsDate(before: Issue, action: DateAction, after: Issue) {
  if (before.id !== after.id || after.listIncomplete) return false
  if (action.kind === 'due' || action.kind === 'clearDue') {
    return after.status === before.status && after.deferUntil === before.deferUntil
      && (action.kind === 'due' ? instant(after.dueAt) === instant(action.at) : after.dueAt === null)
  }
  return before.dueAt === after.dueAt && after.status === (action.kind === 'undefer' ? 'open' : 'deferred')
    && (action.kind === 'defer' ? instant(after.deferUntil) === instant(action.at) : after.deferUntil === null)
}
