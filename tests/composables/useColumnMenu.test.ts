import { afterEach, expect, it } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { useColumnMenu } from '~/composables/useColumnMenu'

async function mountMenu() {
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp({
    setup() {
      const { menuRef, isOpen } = useColumnMenu()
      return () => h('div', { ref: menuRef }, [
        h('button', {
          'aria-expanded': isOpen.value,
          onClick: () => { isOpen.value = !isOpen.value },
        }, [h('svg')]),
        isOpen.value && h('input'),
      ])
    },
  })
  app.mount(host)
  const outside = document.body.appendChild(document.createElement('button'))
  const trigger = host.querySelector('button')!
  const icon = host.querySelector('svg')!
  const click = async (target: Element) => {
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    // VueUse groups clicks within one event-loop turn (e.g. label + checkbox).
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  await nextTick()
  await click(icon)
  return { host, trigger, icon, outside, click, unmount: () => app.unmount() }
}

afterEach(() => document.body.replaceChildren())

it('keeps internal clicks open and closes on the trigger or an outside click', async () => {
  const { host, trigger, icon, outside, click, unmount } = await mountMenu()
  try {
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    await click(host.querySelector('input')!)
    expect(host.querySelector('input')).not.toBeNull()
    await click(icon)
    expect(host.querySelector('input')).toBeNull()
    await click(trigger)
    await click(outside)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  } finally {
    unmount()
  }
})

it('closes on Escape without stealing focus from another control', async () => {
  const { host, trigger, outside, click, unmount } = await mountMenu()
  try {
    for (const target of [host.querySelector('input')!, outside]) {
      target.focus()
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await nextTick()
      expect(host.querySelector('input')).toBeNull()
      expect(document.activeElement).toBe(target === outside ? outside : trigger)
      if (target !== outside) await click(trigger)
    }
  } finally {
    unmount()
  }
})
