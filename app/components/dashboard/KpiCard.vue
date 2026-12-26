<script setup lang="ts">
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '~/components/ui/tooltip'

const props = defineProps<{
  title: string
  value: number | null
  color?: string
  active?: boolean
  tooltip?: string
}>()

defineEmits<{
  click: []
}>()

const { currentTheme } = useTheme()
const isNeon = computed(() => currentTheme.value.id === 'neon')
const indicator = computed(() => props.value === 0 || props.value === null ? undefined : props.color)
const numberColor = computed(() => indicator.value ?? (props.value === 0 ? 'var(--signal-neutral)' : undefined))
const neonStyle = computed(() => {
  const color = indicator.value ?? 'var(--signal-neutral)'
  return {
    background: `color-mix(in srgb, ${color} 8%, transparent)`,
    borderColor: `color-mix(in srgb, ${color} 25%, transparent)`,
    boxShadow: `inset 0 0 14px color-mix(in srgb, ${color} 6%, transparent)`,
  }
})
</script>

<template>
  <Tooltip v-if="tooltip">
    <TooltipTrigger as-child>
      <button
        class="px-2.5 py-1.5 rounded-md text-left transition-colors min-w-[90px]"
        :class="[
          active ? 'outline-2 outline-primary' : '',
          isNeon
            ? 'border hover:brightness-125'
            : 'bg-secondary/30 border border-border/50 hover:bg-secondary/50'
        ]"
        :style="isNeon ? neonStyle : {}"
        :aria-pressed="active" :disabled="value === null"
        @click="$emit('click')"
      >
        <div
          class="mb-0.5 whitespace-nowrap text-[10px] uppercase tracking-wide text-signal-neutral"
        >
          {{ title }}
        </div>
        <div class="text-lg font-bold" :style="{ color: numberColor }">
          {{ value ?? '—' }}
        </div>
      </button>
    </TooltipTrigger>
    <TooltipContent>{{ tooltip }}</TooltipContent>
  </Tooltip>
  <button
    v-else
    class="px-2.5 py-1.5 rounded-md text-left transition-colors min-w-[90px]"
    :class="[
      active ? 'outline-2 outline-primary' : '',
      isNeon
        ? 'border hover:brightness-125'
        : 'bg-secondary/30 border border-border/50 hover:bg-secondary/50'
    ]"
    :style="isNeon ? neonStyle : {}"
    :aria-pressed="active" :disabled="value === null"
    @click="$emit('click')"
  >
    <div
      class="mb-0.5 whitespace-nowrap text-[10px] uppercase tracking-wide text-signal-neutral"
    >
      {{ title }}
    </div>
    <div class="text-lg font-bold" :style="{ color: numberColor }">
      {{ value ?? '—' }}
    </div>
  </button>
</template>
