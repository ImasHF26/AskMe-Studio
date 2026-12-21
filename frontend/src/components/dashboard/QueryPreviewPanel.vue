<template>
  <UiCard class="p-4 mb-4 query-panel" rounded="lg">
    <div class="flex items-center justify-between mb-2">
      <h3 class="text-lg font-semibold">Generated Query</h3>
      <UiChip size="small" color="blue" variant="tonal">
        Confidence: {{ Math.round(copilot.confidence * 100) || 0 }}%
      </UiChip>
    </div>

    <UiAlert v-if="!copilot.generatedSql" variant="tonal" type="info" density="compact" class="mb-3">
      Run a question to generate SQL preview.
    </UiAlert>

    <pre v-else class="query-block">{{ copilot.generatedSql }}</pre>

    <UiAlert v-if="copilot.reasoning" variant="tonal" type="success" density="compact">
      {{ copilot.reasoning }}
    </UiAlert>
  </UiCard>
</template>

<script setup lang="ts">
import { useCopilotStore } from '../../stores/copilot.store';

const copilot = useCopilotStore();
</script>

<style scoped>
.query-block {
  background: var(--askme-code-bg);
  border: 1px solid var(--askme-border);
  border-radius: 8px;
  padding: 12px;
  font-size: 13px;
  color: var(--askme-code-ink);
  overflow-x: auto;
  margin-bottom: 12px;
  white-space: pre-wrap;
  box-shadow: inset 0 0 28px color-mix(in oklch, var(--primary) 5.5%, transparent);
}

.query-panel {
  background: var(--askme-panel-gradient) !important;
}
</style>
