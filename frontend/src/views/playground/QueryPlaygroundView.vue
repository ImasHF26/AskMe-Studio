<template>
  <div class="query-playground-view">
    <QueryPreviewPanel />
    <AIChatPanel class="query-playground-chat" />
  </div>
</template>

<script setup lang="ts">
import AIChatPanel from '../../components/chat/AIChatPanel.vue';
import QueryPreviewPanel from '../../components/dashboard/QueryPreviewPanel.vue';
</script>

<style scoped>
.query-playground-view {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 12px;
  height: 100%;
  min-height: 0;
}

.query-playground-view :deep(.query-panel) {
  margin-bottom: 0 !important;
}

.query-playground-chat {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  max-width: 100%;
}

.query-playground-chat :deep(.chat-header-bar) {
  flex: 0 0 auto;
}

.query-playground-chat :deep(.chat-thread) {
  flex: 1 1 0;
  height: auto;
  max-height: none;
}
</style>
