<script setup lang="ts">
  import { TooltipProvider } from '~/components/ui/tooltip'
  import { NotificationToast } from '~/components/ui/notification-toast'
  import { Button } from '~/components/ui/button'

  const { ready, checking, error, confirmationRequired, init } = useCliClient()
  const { locale } = useLocale()
  const { isDark } = useTheme()
  const { showUpdateDialog, showAboutDialog, showSettingsDialog, initializeMenu } = useAppMenu()

  useHead({
    title: 'Beads Task-Issue Tracker',
    meta: [
      { name: 'description', content: 'Beads Task / Issue Tracking Manager' },
      { name: 'theme-color', content: () => isDark.value ? '#1e1e1e' : '#ffffff' },
    ],
    htmlAttrs: {
      lang: () => locale.value,
      class: () => isDark.value ? 'dark' : '',
    },
  })

  async function start(confirmBd = false) {
    await init(confirmBd)
    if (!ready.value) {
      await nextTick()
      document.getElementById('cli-action')?.focus()
      return
    }
    initializeMenu()
    if (import.meta.dev) {
      // Dev-only hook for Tauri MCP visual QA — lets headless tests open Settings.
      ;(window as unknown as { __openSettings?: () => void }).__openSettings = () => {
        showSettingsDialog.value = true
      }
    }
  }

  onMounted(() => start())
</script>

<template>
  <TooltipProvider v-if="ready">
    <NuxtPage />
    <LayoutUpdateDialog v-model:open="showUpdateDialog" />
    <LayoutAboutDialog v-model:open="showAboutDialog" />
    <LayoutSettingsDialog v-model:open="showSettingsDialog" />
    <NotificationToast />
  </TooltipProvider>
  <main v-else class="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
    <section class="max-w-md space-y-4" aria-labelledby="cli-title">
      <h1 id="cli-title" class="text-xl font-semibold">{{ $t(confirmationRequired ? 'cliStartup.legacy' : 'cliStartup.title') }}</h1>
      <p v-if="confirmationRequired">{{ $t('cliStartup.warning') }}</p>
      <p v-if="error" role="alert" class="text-destructive">{{ $t(`cliStartup.${error}`) }}</p>
      <p v-if="checking" role="status">{{ $t('cliStartup.checking') }}</p>
      <Button v-else id="cli-action" @click="start(confirmationRequired)">
        {{ $t(confirmationRequired ? 'cliStartup.choose' : 'cliStartup.retry') }}
      </Button>
    </section>
  </main>
</template>
