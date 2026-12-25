/** bd may return project-defined types, including names no longer in its catalog. */
export type IssueType = string
export const LEGACY_ISSUE_TYPES = ['bug', 'task', 'feature', 'epic', 'chore', 'spike', 'story', 'milestone'] as const

/** System records remain browsable but aren't tasks for creation or reporting. */
export function isSystemIssueType(type: IssueType): boolean {
  return ['message', 'molecule', 'gate', 'event'].includes(type)
}

export type BuiltInStatus = 'open' | 'in_progress' | 'blocked' | 'closed' | 'deferred' | 'pinned' | 'hooked'
export type IssueStatus = BuiltInStatus | (string & {})
export type IssuePriority = 'p0' | 'p1' | 'p2' | 'p3' | 'p4'

/** Raw bd history sources. Null rows mark missing or mismatched records. */
export interface HistorySources {
  events: { event_type: string; created_at: string; actor?: string; old_value?: string; new_value?: string; comment?: string; comment_id?: string | number }
  comments: { id: string | number; author: string; created_at: string; text: string }
  versions: { CommitDate: string; Issue: { id: string; assignee?: string } }
}

export type HistoryRows<K extends keyof HistorySources> = (HistorySources[K] | null)[]

export interface Comment {
  id: string
  author: string
  content: string
  createdAt: string
}

export interface ChildIssue {
  id: string
  title: string
  status: IssueStatus
  priority: IssuePriority
  blockedBy?: string[]
}

export interface ParentIssue {
  id: string
  title: string
  status: IssueStatus
  priority: IssuePriority
  blockedBy?: string[]
}

export interface Relation {
  id: string
  title: string
  status: string
  priority: string
  relationType: string
  direction: string
}

/** bd gate timeout is a duration in nanoseconds, not a deadline. */
export interface Gate {
  id: string
  kind?: string | null
  status?: string | null
  description?: string | null
  target?: string | null
  createdAt?: string | null
  timeoutNs?: number | null
  closeReason?: string | null
}

export interface Issue {
  /** Undefined if the source cannot establish complete gate links. */
  gates?: Gate[]
  /** Retained for display only; not evidence of a write. */
  gatesStale?: boolean
  id: string
  title: string
  description: string
  type: IssueType
  status: IssueStatus
  priority: IssuePriority
  assignee?: string
  heartbeatAt?: string | null
  leaseExpiresAt?: string | null
  /** null is an explicit absence; undefined is an unknown source. */
  dueAt?: string | null
  deferUntil?: string | null
  listIncomplete?: boolean
  labels: string[]
  createdAt: string
  updatedAt: string
  startedAt?: string | null
  closedAt?: string
  comments: Comment[]
  /** A missing collection or failed detail read is not a confirmed empty list. */
  commentsIncomplete?: boolean
  dependentsIncomplete?: boolean
  blockedBy?: string[]
  blocks?: string[]
  externalRef?: string
  estimateMinutes?: number
  designNotes?: string
  acceptanceCriteria?: string
  workingNotes?: string
  parent?: ParentIssue
  children?: ChildIssue[]
  relations?: Relation[]
  metadata?: string
  specId?: string
  commentCount?: number
  dependencyCount?: number
  dependentCount?: number
}

export interface FilterState {
  status: IssueStatus[]
  type: IssueType[]
  priority: IssuePriority[]
  assignee: string[]
  search: string
  labels: string[]
}

export interface ColumnConfig {
  id: string
  label: string
  visible: boolean
  sortable: boolean
}

export interface DashboardStats {
  total: number
  open: number
  inProgress: number
  inReview: number
  blocked: number
  closed: number
  deferred: number
  workflow: number
  ready: number | null
  byType: Record<IssueType, number>
  byPriority: Record<IssuePriority, number>
}

export interface CreateIssuePayload {
  title: string
  description?: string
  type?: IssueType
  priority?: IssuePriority
  assignee?: string
  labels?: string[]
  externalRef?: string
  estimateMinutes?: number
  designNotes?: string
  acceptanceCriteria?: string
  workingNotes?: string
  parent?: string // Parent epic ID for hierarchical child
  specId?: string
}

export interface UpdateIssuePayload {
  /** Status and full assignee covered by the deferral warning, not draft values. */
  expectedClaim?: { status: IssueStatus; assignee: string }
  title?: string
  description?: string
  type?: IssueType
  status?: IssueStatus
  priority?: IssuePriority
  assignee?: string
  labels?: string[]
  externalRef?: string
  estimateMinutes?: number
  designNotes?: string
  acceptanceCriteria?: string
  workingNotes?: string
  parent?: string | null // null or empty string to detach, string ID to attach
  metadata?: string
  specId?: string
}

export interface CollapsibleState {
  dashboard: boolean
  issues: boolean
  details: boolean
}

export type NotificationType = 'info' | 'success' | 'error' | 'warning'

export interface Notification {
  id: number
  message: string
  description?: string
  type: NotificationType
  issueId?: string
  timestamp: number
  read?: boolean
}
