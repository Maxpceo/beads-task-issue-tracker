<script setup lang="ts">
import { GitPullRequest, Hourglass, Link2, Timer, UserRound, Workflow } from 'lucide-vue-next'

defineProps<{ kind?: string | null }>()
</script>

<template>
  <UserRound v-if="kind === 'human'" aria-hidden="true" />
  <Timer v-else-if="kind === 'timer'" aria-hidden="true" />
  <GitPullRequest v-else-if="kind === 'gh:pr'" aria-hidden="true" />
  <Workflow v-else-if="kind === 'gh:run'" aria-hidden="true" />
  <Link2 v-else-if="kind === 'bead'" aria-hidden="true" />
  <Hourglass v-else aria-hidden="true" />
</template>
