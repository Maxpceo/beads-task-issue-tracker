<script setup lang="ts">
import { computed, useId } from 'vue'
import { Braces, Plus, Trash2, X } from 'lucide-vue-next'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '~/components/ui/dialog'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { matchesMetadata, metadataValues, type MetadataCondition, type MetadataIndex } from '~/utils/metadata'

const conditions = defineModel<MetadataCondition[]>({ required: true })
const props = defineProps<{
  getIndex: () => MetadataIndex
  total: number
  incomplete: boolean
  error?: string | null
}>()
const id = useId()
const draft = defineModel<MetadataCondition[] | null>('draft', { default: null })
const rules = computed(() => draft.value ?? [])
const keys = computed(() => {
  const names = new Set<string>()
  for (const fields of props.getIndex().values()) {
    for (const key of fields.keys()) names.add(key)
  }
  return [...names].sort()
})
const available = computed(() => keys.value.filter(key => !rules.value.some(rule => rule.key === key)))
const suggestions = computed(() => rules.value.map(rule => rule.value === undefined ? [] : metadataValues(props.getIndex(), rule.key)))
const valid = computed(() => rules.value.every(rule => rule.value !== ''))
const count = computed(() => {
  let found = 0
  for (const fields of props.getIndex().values()) {
    if (matchesMetadata(fields, rules.value)) found++
  }
  return found
})

function add() {
  const key = available.value[0]
  if (key !== undefined) rules.value.push({ key })
}
function setOpen(open: boolean) {
  if (!open) {
    draft.value = null
    return
  }
  const first = keys.value[0]
  draft.value = conditions.value.length ? conditions.value.map(rule => ({ ...rule }))
    : first === undefined ? [] : [{ key: first }]
}
function apply() {
  if (!valid.value) return
  conditions.value = rules.value.map(rule => ({ ...rule }))
  draft.value = null
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-1.5 text-xs">
    <Dialog :open="draft !== null" @update:open="setOpen">
      <DialogTrigger as-child>
        <Button variant="outline" size="sm" class="h-7 text-xs"><Braces />{{ $t('metadataFilter.label') }}</Button>
      </DialogTrigger>
      <DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{{ $t('metadataFilter.title') }}</DialogTitle>
          <DialogDescription>{{ $t('metadataFilter.description') }}</DialogDescription>
        </DialogHeader>
        <form class="grid min-w-0 gap-3" @submit.prevent="apply">
          <template v-for="(rule, i) in rules" :key="i">
            <span v-if="i" class="text-center text-xs text-muted-foreground">{{ $t('metadataFilter.and') }}</span>
            <div class="min-w-0 space-y-3 rounded-lg border bg-muted/20 p-3">
              <div class="flex items-end gap-2">
                <label class="min-w-0 flex-1 text-xs">{{ $t('metadataFilter.field') }}
                  <select v-model="rule.key" class="mt-1 block h-9 w-full rounded-md border bg-background px-2 font-mono text-sm" @change="rule.value = rule.value === undefined ? undefined : ''">
                    <option v-for="key in [rule.key, ...available]" :key="key" :value="key">{{ key }}</option>
                  </select>
                </label>
                <label class="min-w-0 flex-1 text-xs">{{ $t('metadataFilter.condition') }}
                  <select :value="rule.value === undefined ? 'has' : 'equals'" class="mt-1 block h-9 w-full rounded-md border bg-background px-2 text-sm" @change="rule.value = ($event.target as HTMLSelectElement).value === 'has' ? undefined : ''">
                    <option value="has">{{ $t('metadataFilter.has') }}</option>
                    <option value="equals">{{ $t('metadataFilter.equals') }}</option>
                  </select>
                </label>
                <Button type="button" size="icon" variant="ghost" :aria-label="$t('metadataFilter.remove', { key: rule.key })" @click="rules.splice(i, 1)"><Trash2 /></Button>
              </div>
              <label v-if="rule.value !== undefined" class="block text-xs">{{ $t('metadataFilter.value') }}
                <Input v-model="rule.value" :list="`${id}-${i}`" class="mt-1 font-mono" :placeholder="$t('metadataFilter.enter')" />
                <datalist :id="`${id}-${i}`">
                  <option v-for="value in suggestions[i]" :key="value" :value="value" />
                </datalist>
              </label>
            </div>
          </template>
          <Button v-if="available.length" type="button" variant="outline" size="sm" class="justify-self-start" @click="add"><Plus />{{ $t('metadataFilter.add') }}</Button>
          <p v-if="error" role="alert" class="break-words text-sm text-destructive">{{ error }}</p>
          <p role="status" class="text-sm text-muted-foreground">
            <template v-if="incomplete">{{ $t('metadataFilter.partial') }}</template>
            <template v-else-if="!keys.length && !rules.length">{{ $t('metadataFilter.noKeys') }}</template>
            <template v-else-if="!valid">{{ $t('metadataFilter.enter') }}</template>
            <template v-else>{{ $t('metadataFilter.preview', { count, total: getIndex().size }) }}</template>
          </p>
          <DialogFooter class="flex-wrap gap-2">
            <Button type="button" variant="ghost" class="mr-auto" @click="draft = []">{{ $t('metadataFilter.reset') }}</Button>
            <Button type="button" variant="outline" @click="draft = null">{{ $t('common.cancel') }}</Button>
            <Button type="submit" :disabled="!valid">{{ $t('metadataFilter.apply') }}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <div v-for="(rule, i) in conditions" :key="rule.key" class="inline-flex max-w-full items-center rounded bg-sky-500/10 text-sky-800 dark:text-sky-300">
      <span class="break-all px-2 py-1 font-mono">{{ rule.value === undefined ? $t('metadataFilter.present', { key: rule.key }) : `${rule.key} = ${rule.value}` }}</span>
      <Button variant="ghost" size="icon" class="size-6" :aria-label="$t('metadataFilter.remove', { key: rule.key })" @click="conditions = conditions.filter((_, n) => n !== i)"><X /></Button>
    </div>
    <template v-if="conditions.length">
      <span role="status" class="ml-auto text-muted-foreground">{{ incomplete ? $t('metadataFilter.partial') : $t('metadataFilter.found', { count: total }) }}</span>
      <p v-if="error" role="alert" class="w-full break-words text-destructive">{{ error }}</p>
      <div v-if="!incomplete && !total" class="w-full text-muted-foreground">
        {{ $t('metadataFilter.empty') }}
        <Button variant="link" size="sm" @click="conditions = []">{{ $t('metadataFilter.reset') }}</Button>
      </div>
    </template>
  </div>
</template>
