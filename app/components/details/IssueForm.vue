<script setup lang="ts">
import { useIssueTypes } from '~/composables/useIssueTypes'
import { useStatuses } from '~/composables/useStatuses'
import { nextTick } from 'vue'
import { ImageIcon } from 'lucide-vue-next'
import { logFrontend } from '~/utils/bd-api'
import { losesClaim } from '~/utils/issue-dates'
import { changedIssueFields, issueFormValues } from '~/utils/issue-form'
import type { Issue, IssuePriority, UpdateIssuePayload } from '~/types/issue'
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
  /** Hide structural parent selection unless editing an existing link. */
  dotNotationParent?: boolean
}>()

const { t } = useI18n()
const { beadsPath } = useBeadsPath()
const { notify } = useNotification()

const emit = defineEmits<{
  save: [payload: UpdateIssuePayload]
  cancel: []
}>()

let original = issueFormValues(props.issue, props.defaultParent)
const form = reactive({ ...original, labels: [...original.labels] })

// Polling the same issue must not reset either the draft or its baseline.
watch(() => props.issue?.id, () => {
  original = issueFormValues(props.issue, props.defaultParent)
  Object.assign(form, original, { labels: [...original.labels] })
})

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

const { issueTypes, creatableTypes } = useIssueTypes(() => props.isNew ? undefined : props.issue?.type)
const { statuses, getMeta, statusLoadFailed } = useStatuses()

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

const confirmDeferral = ref(false)
let needsConfirmation = false
watch([() => props.issue?.id, () => form.status], () => { confirmDeferral.value = false })
watch([() => props.issue?.id, () => props.issue?.status, () => props.issue?.assignee ?? ''], ([id], [previousId]) => {
  needsConfirmation = id === previousId
  confirmDeferral.value = needsConfirmation && form.status === 'deferred' && original.status !== 'deferred'
})

const handleSubmit = (confirmed = false) => {
  if (props.isSaving) return
  if (props.isNew) {
    emit('save', { ...form, parent: form.parent.trim(), estimateMinutes: form.estimateMinutes || undefined })
    return
  }
  const changes = changedIssueFields(original, form)
  if (changes.status === 'deferred' && props.issue) {
    if (!confirmed && (needsConfirmation || losesClaim(props.issue.status, changes.status))) {
      confirmDeferral.value = true
      return
    }
    // A rejected guard may be followed by a failed refresh or a return to the original owner.
    needsConfirmation = true
    changes.expectedClaim = { status: props.issue.status, assignee: props.issue.assignee ?? '' }
  }
  confirmDeferral.value = false
  if (Object.keys(changes).length) emit('save', changes)
  else emit('cancel')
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
  <form class="h-full flex flex-col" @submit.prevent="handleSubmit()">
    <!-- Header fixe: Type, Status, Priority + Title -->
    <div class="space-y-3 pb-3 border-b border-border">
      <div class="flex items-center gap-4">
        <div class="flex items-center gap-1.5">
          <Label for="type" class="text-[10px] uppercase tracking-wide text-sky-400 whitespace-nowrap">{{ t('details.form.type') }}</Label>
          <Select v-model="form.type">
            <SelectTrigger id="type" class="h-7 text-xs w-28" :title="form.type">
              <SelectValue :placeholder="t('details.form.type')" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="type in (isNew ? creatableTypes : issueTypes)"
                :key="type"
                :value="type"
                class="text-xs"
              >
                {{ type }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="flex items-center gap-1.5">
          <Label for="status" class="text-[10px] uppercase tracking-wide text-sky-400 whitespace-nowrap">{{ t('details.form.status') }}</Label>
          <Select v-model="form.status" :disabled="isNew">
            <SelectTrigger id="status" class="h-7 text-xs w-32" :title="form.status">
              <SelectValue :placeholder="t('details.form.status')" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="status in statuses"
                :key="status.name"
                :value="status.name"
                class="text-xs"
              >
                {{ status.isBuiltIn ? t(`issues.statusLabels.${status.name}`, status.name) : status.name }}
              </SelectItem>
              <SelectItem v-if="form.status && !getMeta(form.status)" :value="form.status" class="text-xs">
                {{ form.status }}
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

        <div v-if="issue?.parent?.id || (filteredEpics.length > 0 && form.type !== 'epic' && !dotNotationParent)" class="flex items-center gap-1.5">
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
      <p v-if="statusLoadFailed && !isNew" role="alert" class="text-xs text-destructive">
        {{ $t('issues.statusLoadFailed') }}
      </p>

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
    <div v-if="confirmDeferral" role="alert" class="space-y-2 border-t pt-3 text-xs">
      <p class="wrap-anywhere">{{ t('dates.confirmTarget', { status: issue?.status, assignee: issue?.assignee || t('details.empty.unassigned') }) }}</p>
      <p v-if="losesClaim(issue?.status, form.status)">{{ t('dates.claim') }}</p>
      <Button type="button" size="sm" variant="outline" @click="confirmDeferral = false">{{ t('common.cancel') }}</Button>
      <Button type="button" size="sm" :disabled="isSaving" @click="handleSubmit(true)">{{ t('common.confirm') }}</Button>
    </div>
    <div v-else class="flex justify-end gap-2 pt-3 border-t border-border">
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
