<script setup lang="ts">
import type { MetadataCondition } from '~/utils/metadata'

defineProps<{ fields?: Map<string, string>; conditions: MetadataCondition[] }>()
</script>

<template>
  <div v-if="fields" class="mt-1 flex flex-wrap gap-x-2 font-mono text-[11px] [overflow-wrap:anywhere]">
    <span v-for="{ key } in conditions" :key="key" class="text-muted-foreground">{{ key }}=<span class="text-sky-800 dark:text-sky-300">{{ fields.get(key) }}</span></span>
  </div>
</template>
