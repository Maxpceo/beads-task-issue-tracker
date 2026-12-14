<script setup lang="ts">
import type { createIssueDateFormatter } from '~/utils/date-format'

const props = defineProps<{ value?: string; format: ReturnType<typeof createIssueDateFormatter> }>()
const date = computed(() => props.format(props.value))
</script>

<template>
  <span class="text-xs text-muted-foreground" :title="date.full">
    <span aria-hidden="true">{{ date.short }}</span>
    <span class="sr-only">{{ date.full ?? date.short }}</span>
  </span>
</template>
