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

// Parse a CSS color string to extract RGB for rgba()
const parseColorToRgb = (color: string): string | null => {
  // Handle var(--xxx) by reading computed style
  if (color.startsWith('var(')) {
    if (!import.meta.client) return null
    const varName = color.slice(4, -1).trim()
    const resolved = getComputedStyle(document.documentElement).getPropertyValue(varName).trim()
    if (resolved) return parseColorToRgb(resolved)
    return null
  }
  // Handle #hex
  if (color.startsWith('#')) {
    const hex = color.slice(1)
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    return `${r}, ${g}, ${b}`
  }
  return null
}

const neonStyle = computed(() => {
  if (!isNeon.value) return {}
  const rgb = indicator.value ? parseColorToRgb(indicator.value) : '224, 224, 232' // foreground neutral
  if (!rgb) return {}
  return {
    background: `rgba(${rgb}, 0.08)`,
    borderColor: `rgba(${rgb}, 0.25)`,
    boxShadow: `inset 0 0 14px rgba(${rgb}, 0.06)`,
  }
})

const neonTitleStyle = computed(() => {
  if (!isNeon.value) return {}
  if (indicator.value) return { color: indicator.value, opacity: 0.6 }
  return {}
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
        :disabled="value === null"
        @click="$emit('click')"
      >
        <div
          class="text-[9px] uppercase tracking-wide mb-0.5 whitespace-nowrap"
          :class="isNeon && indicator ? '' : 'text-signal-neutral'"
          :style="neonTitleStyle"
        >
          {{ title }}
        </div>
        <div class="text-lg font-bold" :style="{ color: indicator ?? (value === 0 ? 'var(--signal-neutral)' : undefined) }">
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
    :disabled="value === null"
    @click="$emit('click')"
  >
    <div
      class="text-[9px] uppercase tracking-wide mb-0.5 whitespace-nowrap"
      :class="isNeon && indicator ? '' : 'text-signal-neutral'"
      :style="neonTitleStyle"
    >
      {{ title }}
    </div>
    <div class="text-lg font-bold" :style="{ color: indicator ?? (value === 0 ? 'var(--signal-neutral)' : undefined) }">
      {{ value ?? '—' }}
    </div>
  </button>
</template>
