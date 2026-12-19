<script setup lang="ts">
import { nextTick } from 'vue'
import { ImageIcon } from 'lucide-vue-next'
import { logFrontend } from '~/utils/bd-api'
import type { Issue, IssueType, IssueStatus, IssuePriority, UpdateIssuePayload } from '~/types/issue'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { Textarea } from '~/components/ui/textarea'
import { Label } from '~/components/ui/label'
import { ScrollArea } from '~/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '~/components/ui/select'
import { LabelMultiSelect } from '~/components/ui/label-multiselect'
import { invoke } from '@tauri-apps/api/core'

interface EpicOption {
  id: string
  title: string
}

const props = defineProps<{
  issue?: Issue | null
  isNew?: boolean
  isSaving?: boolean
  saveError?: string | null
  availableEpics?: EpicOption[]
  availableLabels?: string[]
  defaultParent?: string
  /** bd >= 0.50: parent-child is structural (dot notation), hide parent selector */
  dotNotationParent?: boolean
}>()

const { t } = useI18n()
const { beadsPath } = useBeadsPath()
const { notify } = useNotification()

const emit = defineEmits<{
  save: [payload: UpdateIssuePayload]
  cancel: []
}>()

// Clean externalRef for display
const cleanExternalRef = (ref: string | undefined): string => {
  if (!ref) return ''
  return ref
}

const form = reactive({
  title: props.issue?.title || '',
  description: props.issue?.description || '',
  type: props.issue?.type || 'task',
  status: props.issue?.status || 'open',
  priority: props.issue?.priority || 'p3',
  assignee: props.issue?.assignee || '',
  labels: props.issue?.labels || [] as string[],
  externalRef: cleanExternalRef(props.issue?.externalRef),
  estimateMinutes: props.issue?.estimateMinutes as number | undefined,
  designNotes: props.issue?.designNotes || '',
  acceptanceCriteria: props.issue?.acceptanceCriteria || '',
  workingNotes: props.issue?.workingNotes || '',
  parent: props.issue?.parent?.id || props.defaultParent || '',
  specId: props.issue?.specId || '',
})

watch(
  () => props.issue,
  (newIssue, previous) => {
    // A background refresh must not overwrite a rejected draft.
    if (props.saveError && newIssue?.id === previous?.id) return
    if (newIssue) {
      form.title = newIssue.title
      form.description = newIssue.description || ''
      form.type = newIssue.type
      form.status = newIssue.status
      form.priority = newIssue.priority
      form.assignee = newIssue.assignee || ''
      form.labels = newIssue.labels || []
      form.externalRef = cleanExternalRef(newIssue.externalRef)
      form.estimateMinutes = newIssue.estimateMinutes
      form.designNotes = newIssue.designNotes || ''
      form.acceptanceCriteria = newIssue.acceptanceCriteria || ''
      form.workingNotes = newIssue.workingNotes || ''
      form.parent = newIssue.parent?.id || ''
      form.specId = newIssue.specId || ''
    }
  }
)

// When defaultParent changes (e.g., when creating child from epic), update form
watch(
  () => props.defaultParent,
  (newParent) => {
    if (props.isNew && newParent) {
      form.parent = newParent
    }
  }
)

watch(
  () => props.isNew,
  (isNew) => {
    if (isNew) {
      nextTick(() => {
        const titleInput = document.getElementById('title') as HTMLInputElement | null
        titleInput?.focus()
      })
    }
  },
  { immediate: true }
)

const typeOptions = computed<{ value: IssueType; label: string }[]>(() => [
  { value: 'bug', label: t('issues.typeLabels.bug') },
  { value: 'task', label: t('issues.typeLabels.task') },
  { value: 'feature', label: t('issues.typeLabels.feature') },
  { value: 'epic', label: t('issues.typeLabels.epic') },
  { value: 'chore', label: t('issues.typeLabels.chore') },
  { value: 'spike', label: t('issues.typeLabels.spike') },
  { value: 'story', label: t('issues.typeLabels.story') },
  { value: 'milestone', label: t('issues.typeLabels.milestone') },
])

const statusOptions = computed<{ value: IssueStatus; label: string }[]>(() => [
  { value: 'open', label: t('issues.statusLabels.open') },
  { value: 'in_progress', label: t('issues.statusLabels.in_progress') },
  { value: 'blocked', label: t('issues.statusLabels.blocked') },
  { value: 'closed', label: t('issues.statusLabels.closed') },
  { value: 'deferred', label: t('issues.statusLabels.deferred') },
  { value: 'pinned', label: t('issues.statusLabels.pinned') },
  { value: 'hooked', label: t('issues.statusLabels.hooked') },
])

const priorityOptions = computed<{ value: IssuePriority; label: string }[]>(() => [
  { value: 'p0', label: t('issues.priorityLabels.p0') },
  { value: 'p1', label: t('issues.priorityLabels.p1') },
  { value: 'p2', label: t('issues.priorityLabels.p2') },
  { value: 'p3', label: t('issues.priorityLabels.p3') },
  { value: 'p4', label: t('issues.priorityLabels.p4') },
])

// Special value for "no parent" since SelectItem doesn't allow empty string
const NO_PARENT_VALUE = '__none__'

// Filter out current issue from available epics (can't be parent of itself)
const filteredEpics = computed(() => {
  if (!props.availableEpics) return []
  if (!props.issue?.id) return props.availableEpics
  return props.availableEpics.filter(epic => epic.id !== props.issue?.id)
})

// Convert form.parent for display (empty string -> NO_PARENT_VALUE)
const parentSelectValue = computed({
  get: () => form.parent || NO_PARENT_VALUE,
  set: (val: string) => {
    form.parent = val === NO_PARENT_VALUE ? '' : val
  }
})

const handleSubmit = () => {
  // Determine parent value:
  // - Empty string "" means detach (pass empty to bd CLI)
  // - Non-empty string means attach to that epic
  const parentValue = form.parent.trim()

  const payload: UpdateIssuePayload = {
    title: form.title,
    description: form.description,
    type: form.type as IssueType,
    status: form.status as IssueStatus,
    priority: form.priority as IssuePriority,
    assignee: form.assignee,
    labels: form.labels,
    externalRef: form.externalRef,
    estimateMinutes: form.estimateMinutes || undefined,
    designNotes: form.designNotes,
    acceptanceCriteria: form.acceptanceCriteria,
    workingNotes: form.workingNotes,
    parent: parentValue, // Empty string to detach, epic ID to attach
    specId: form.specId || undefined,
  }
  emit('save', payload)
}

const attachFile = async () => {
  const { open } = await import('@tauri-apps/plugin-dialog')

  const selected = await open({
    multiple: true,
    filters: [
      { name: 'All supported files', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'md', 'markdown'] },
      { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] },
      { name: 'Markdown', extensions: ['md', 'markdown'] },
    ],
  })

  if (selected && selected.length > 0) {
    const issueId = props.issue?.id || `new-${Date.now()}`
    for (const sourcePath of selected) {
      try {
        await invoke<string>('copy_file_to_attachments', {
          projectPath: beadsPath.value,
          sourcePath,
          issueId,
        })
      } catch (error) {
        logFrontend('error', '[IssueForm] Failed to copy file: ' + sourcePath + ' ' + (error instanceof Error ? error.message : String(error))).catch(() => {})
      }
    }
  }
}
</script>

<template>
  <form class="h-full flex flex-col" @submit.prevent="handleSubmit">
    <!-- Header fixe: Type, Status, Priority + Title -->
    <div class="space-y-3 pb-3 border-b border-border">
      <div class="flex items-center gap-4">
        <div class="flex items-center gap-1.5">
          <Label for="type" class="text-[10px] uppercase tracking-wide text-sky-400 whitespace-nowrap">{{ t('details.form.type') }}</Label>
          <Select v-model="form.type">
            <SelectTrigger class="h-7 text-xs w-28">
              <SelectValue :placeholder="t('details.form.type')" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="opt in typeOptions"
                :key="opt.value"
                :value="opt.value"
                class="text-xs"
              >
                {{ opt.label }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="flex items-center gap-1.5">
          <Label for="status" class="text-[10px] uppercase tracking-wide text-sky-400 whitespace-nowrap">{{ t('details.form.status') }}</Label>
          <Select v-model="form.status" :disabled="isNew">
            <SelectTrigger class="h-7 text-xs w-32">
              <SelectValue :placeholder="t('details.form.status')" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="opt in statusOptions"
                :key="opt.value"
                :value="opt.value"
                class="text-xs"
              >
                {{ opt.label }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="flex items-center gap-1.5">
          <Label for="priority" class="text-[10px] uppercase tracking-wide text-sky-400 whitespace-nowrap">{{ t('details.form.priority') }}</Label>
          <Select v-model="form.priority">
            <SelectTrigger class="h-7 text-xs w-36">
              <SelectValue :placeholder="t('details.form.priority')" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="opt in priorityOptions"
                :key="opt.value"
                :value="opt.value"
                class="text-xs"
              >
                {{ opt.label }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div v-if="filteredEpics.length > 0 && form.type !== 'epic' && !dotNotationParent" class="flex items-center gap-1.5">
          <Label for="parent" class="text-[10px] uppercase tracking-wide text-sky-400 whitespace-nowrap">{{ t('details.form.parent') }}</Label>
          <Select v-model="parentSelectValue">
            <SelectTrigger class="h-7 text-xs w-40">
              <SelectValue :placeholder="t('details.form.noParent')" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__" class="text-xs text-muted-foreground">
                {{ t('details.form.noParent') }}
              </SelectItem>
              <SelectItem
                v-for="epic in filteredEpics"
                :key="epic.id"
                :value="epic.id"
                class="text-xs"
              >
                {{ epic.id }} - {{ epic.title.slice(0, 20) }}{{ epic.title.length > 20 ? '...' : '' }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div class="space-y-1">
        <Label for="title" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.title') }}</Label>
        <Input
          id="title"
          v-model="form.title"
          :placeholder="t('details.form.titlePlaceholder')"
          required
          class="h-8 text-xs"
        />
      </div>
    </div>

    <!-- Body scrollable: tous les autres champs -->
    <ScrollArea class="flex-1 min-h-0">
      <div class="space-y-3 py-3">
        <div class="space-y-1">
          <Label for="description" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.description') }}</Label>
          <Textarea
            id="description"
            v-model="form.description"
            :placeholder="t('details.form.descriptionPlaceholder')"
            rows="3"
            class="text-xs"
          />
        </div>

        <div class="space-y-1">
          <Label for="assignee" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.assignee') }}</Label>
          <Input
            id="assignee"
            v-model="form.assignee"
            :placeholder="t('details.form.assigneePlaceholder')"
            class="h-8 text-xs"
          />
        </div>

        <div class="space-y-1">
          <Label for="labels" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.labels') }}</Label>
          <LabelMultiSelect
            v-model="form.labels"
            :available-labels="availableLabels || []"
          />
        </div>

        <div class="space-y-1">
          <div class="flex items-center gap-2">
            <Label for="externalRef" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.externalRef') }}</Label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              class="h-5 px-1.5 text-[10px] hover:bg-sky-500/20 hover:border-sky-500 hover:text-sky-400 active:scale-95 active:bg-sky-500/30 transition"
              @click="attachFile"
            >
              <ImageIcon class="w-3 h-3 mr-1" />
              {{ t('details.form.attach') }}
            </Button>
          </div>
          <Textarea
            id="externalRef"
            v-model="form.externalRef"
            :placeholder="t('details.form.externalRefPlaceholder')"
            rows="2"
            class="text-xs"
          />
        </div>

        <div class="space-y-1">
          <Label for="specId" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.specId') }}</Label>
          <Input
            id="specId"
            v-model="form.specId"
            :placeholder="t('details.form.specIdPlaceholder')"
            class="h-8 text-xs"
          />
        </div>

        <div class="space-y-1">
          <Label for="estimateMinutes" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.estimateMinutes') }}</Label>
          <Input
            id="estimateMinutes"
            v-model.number="form.estimateMinutes"
            type="number"
            min="0"
            :placeholder="t('details.form.estimatePlaceholder')"
            class="h-8 text-xs w-32"
          />
        </div>

        <div class="space-y-1">
          <Label for="designNotes" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.designNotes') }}</Label>
          <Textarea
            id="designNotes"
            v-model="form.designNotes"
            :placeholder="t('details.form.designNotesPlaceholder')"
            rows="3"
            class="text-xs"
          />
        </div>

        <div class="space-y-1">
          <Label for="acceptanceCriteria" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.acceptanceCriteria') }}</Label>
          <Textarea
            id="acceptanceCriteria"
            v-model="form.acceptanceCriteria"
            :placeholder="t('details.form.acceptanceCriteriaPlaceholder')"
            rows="3"
            class="text-xs"
          />
        </div>

        <div class="space-y-1">
          <Label for="workingNotes" class="text-[10px] uppercase tracking-wide text-sky-400">{{ t('details.form.workingNotes') }}</Label>
          <Textarea
            id="workingNotes"
            v-model="form.workingNotes"
            :placeholder="t('details.form.workingNotesPlaceholder')"
            rows="3"
            class="text-xs"
          />
        </div>
      </div>
    </ScrollArea>

    <p v-if="saveError" role="alert" class="max-h-24 overflow-y-auto wrap-anywhere text-xs text-destructive">
      {{ saveError }}
    </p>

    <!-- Footer fixe: boutons -->
    <div class="flex justify-end gap-2 pt-3 border-t border-border">
      <Button type="button" variant="outline" size="sm" class="h-7 text-xs" :disabled="isSaving" @click="$emit('cancel')">
        {{ t('details.form.cancel') }}
      </Button>
      <Button type="submit" size="sm" class="h-7 text-xs" :disabled="isSaving">
        <svg v-if="isSaving" class="animate-spin -ml-1 mr-1.5 h-3 w-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
          <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        {{ isSaving ? t('details.form.saving') : (isNew ? t('details.form.create') : t('details.form.save')) }}
      </Button>
    </div>
  </form>
</template>
