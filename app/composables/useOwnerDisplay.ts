import { computed, inject, provide, ref, watch, type InjectionKey, type Ref } from 'vue'
import { useEventListener } from '@vueuse/core'
import type { Issue } from '~/types/issue'
import { claimTime, ownerLabels } from '~/utils/owners'

const displayKey: InjectionKey<{ now: Ref<number>; label: (name: string) => string }> = Symbol('ownerDisplay')

/** One deadline timer per page, including Ready rows and a separately loaded card. */
export function provideOwnerDisplay(issues: Ref<Issue[]>, ready: Ref<Issue[]>, selected: Ref<Issue | null>, holder: Ref<string | undefined>) {
  const now = ref(Date.now())
  const rows = computed(() => [...issues.value, ...ready.value, ...(selected.value ? [selected.value] : [])])
  const labels = computed(() => ownerLabels([...rows.value.map(row => row.assignee || ''), holder.value || '']))
  const deadlines = computed(() => rows.value.map(row => claimTime(row.leaseExpiresAt)))
  const refresh = () => { now.value = Date.now() }
  watch([deadlines, now], ([times], _, cleanup) => {
    const current = Date.now()
    let next = Infinity
    for (const time of times) {
      if (time !== null && time > current) next = Math.min(next, time)
    }
    if (times.some(time => time !== null && time > now.value && time <= current)) refresh()
    if (next === Infinity) return
    const timer = setTimeout(refresh, Math.min(next - current, 2147483647))
    cleanup(() => clearTimeout(timer))
  }, { immediate: true })
  useEventListener('focus', refresh)
  useEventListener(document, 'visibilitychange', refresh)
  provide(displayKey, { now, label: name => labels.value.get(name) ?? name })
  return now
}

export function useOwnerDisplay() {
  return inject(displayKey, () => ({ now: ref(Date.now()), label: (name: string) => name }), true)
}
