import type { Issue } from '~/types/issue'

/** An omitted value tests ownership, not the truthiness of the field. */
export interface MetadataCondition {
  key: string
  value?: string
}

export type MetadataIndex = Map<string, Map<string, string>>

/** Project only top-level fields, preserving literal dots and the original JSON. */
export function indexMetadata(rows: Pick<Issue, 'id' | 'metadata'>[]): MetadataIndex {
  const index: MetadataIndex = new Map()
  for (const { id, metadata } of rows) {
    const fields = new Map<string, string>()
    index.set(id, fields)
    if (!metadata) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(metadata)
    } catch {
      continue // Legacy metadata can be free text.
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue
    for (const [key, value] of Object.entries(parsed)) {
      fields.set(key, typeof value === 'string' ? value : JSON.stringify(value))
    }
  }
  return index
}

/** bd compares scalar fields by their text, including numbers and booleans. */
export function matchesMetadata(fields: Map<string, string> | undefined, conditions: MetadataCondition[]) {
  return !!fields && conditions.every(({ key, value }) =>
    value === undefined ? fields.has(key) : fields.get(key) === value,
  )
}

/** Resolve choices only for fields requested by the open editor. */
export function metadataValues(index: MetadataIndex, key: string) {
  const values = new Set<string>()
  for (const fields of index.values()) {
    const value = fields.get(key)
    if (value !== undefined) values.add(value)
  }
  return [...values].sort()
}
