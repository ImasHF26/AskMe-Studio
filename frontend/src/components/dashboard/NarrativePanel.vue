<template>
  <UiCard class="p-4 mb-4" rounded="xl">
    <h3 class="text-lg font-semibold mb-2">Narrative Insight</h3>

    <UiAlert v-if="!copilot.result?.narrative" variant="tonal" type="info" density="compact">
      Run a query to generate narrative BI insights.
    </UiAlert>

    <p v-else class="text-base">{{ copilot.result.narrative }}</p>
  </UiCard>
</template>

<script setup lang="ts">
import { useCopilotStore } from '../../stores/copilot.store';

const copilot = useCopilotStore();
</script>
