export type DateLocale = 'en' | 'ru'

const INTL_LOCALE: Record<DateLocale, string> = {
  en: 'en-US',
  ru: 'ru-RU',
}

const OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
}

/**
 * Format a date value into a human-readable string using the given locale.
 *
 * @param input - ISO date string, Date object, null, or undefined
 * @param locale - Display locale: 'en' (default) or 'ru'
 * @returns Formatted date string, or '-' for null/undefined/invalid input
 */
export function formatDate(
  input: string | Date | null | undefined,
  locale: DateLocale = 'en'
): string {
  if (input == null) return '-'
  const date = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(date.getTime())) return '-'
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], OPTIONS).format(date)
}

/**
 * Format a date value into a human-readable time string (hours:minutes) using the given locale.
 *
 * @param input - ISO date string, Date object, null, or undefined
 * @param locale - Display locale: 'en' (default) or 'ru'
 * @returns Formatted time string (locale-aware AM/PM vs 24h), or '' for null/undefined/invalid input
 */
export function formatTime(
  input: string | Date | null | undefined,
  locale: DateLocale = 'en'
): string {
  if (input == null) return ''
  const date = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

/** Share formatters across the table for one local calendar day and locale. */
export function createIssueDateFormatter(locale: DateLocale, now: Date) {
  const language = INTL_LOCALE[locale]
  const full = new Intl.DateTimeFormat(language, OPTIONS)
  const compact = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' })
  const withYear = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', year: 'numeric' })
  const clock = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' })
  const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)

  return (input: string | null | undefined) => {
    const date = input ? new Date(input) : null
    if (!date || Number.isNaN(date.getTime())) return { short: '-', full: undefined }

    const time = clock.format(date)
    const day = date.toDateString()
    const offset = day === now.toDateString() ? 0 : day === yesterday.toDateString() ? -1 : null
    const label = offset === null
      ? (date.getFullYear() === now.getFullYear() ? compact : withYear).format(date)
      : relative.format(offset, 'day')
    return {
      short: `${label.charAt(0).toUpperCase()}${label.slice(1)}, ${time}`,
      full: `${full.format(date)}, ${time}`,
    }
  }
}
