import type { Issue, UpdateIssuePayload } from '~/types/issue'

/** Snapshot editable fields without keeping references to polled issue data. */
export function issueFormValues(issue?: Partial<Issue> | null, defaultParent = '') {
  return {
    title: issue?.title ?? '',
    description: issue?.description ?? '',
    type: issue?.type ?? 'task',
    status: issue?.status ?? 'open',
    priority: issue?.priority ?? 'p3',
    assignee: issue?.assignee ?? '',
    labels: [...(issue?.labels ?? [])],
    externalRef: issue?.externalRef ?? '',
    estimateMinutes: issue?.estimateMinutes ?? undefined,
    designNotes: issue?.designNotes ?? '',
    acceptanceCriteria: issue?.acceptanceCriteria ?? '',
    workingNotes: issue?.workingNotes ?? '',
    parent: issue?.parent?.id ?? defaultParent,
    specId: issue?.specId ?? '',
  } satisfies UpdateIssuePayload
}

type FormValues = ReturnType<typeof issueFormValues>

/** Empty number inputs emit ''; bd uses zero to reset an existing estimate. */
export function changedIssueFields(original: FormValues, draft: Omit<FormValues, 'estimateMinutes'> & {
  estimateMinutes?: number | ''
}): UpdateIssuePayload {
  const estimateMinutes = draft.estimateMinutes === '' ? undefined : draft.estimateMinutes
  const values = { ...draft, estimateMinutes: estimateMinutes ?? (original.estimateMinutes == null ? undefined : 0) }
  const changes: UpdateIssuePayload = { ...values }
  for (const key of Object.keys(values) as (keyof FormValues)[]) {
    if (values[key] === original[key]) delete changes[key]
  }
  if (values.labels.length === original.labels.length && values.labels.every(label => original.labels.includes(label))) {
    delete changes.labels
  }
  return changes
}
