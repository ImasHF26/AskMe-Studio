<template>
  <UiCard class="p-3 mb-2 history-card" rounded="xl" border elevation="0">
    <div class="flex items-center justify-between mb-2">
      <h3 class="text-base font-medium font-bold flex items-center gap-2">
        <UiIcon icon="mdi-history" color="primary" size="20" />
        Historique & Sessions
      </h3>
      <UiBtn
        size="x-small"
        variant="text"
        icon="mdi-refresh"
        :loading="copilot.loadingSessions || copilot.loadingHistory"
        title="Rafraîchir"
        @click="refreshAll"
      />
    </div>

    <UiTabs v-model="activeTab" density="compact" color="primary" class="mb-3 history-tabs">
      <UiTab value="sessions" class="text-xs font-bold">
        <UiIcon icon="mdi-chat-processing-outline" size="16" class="mr-1" />
        Conversations
        <UiChip size="x-small" color="primary" variant="flat" class="ml-1">
          {{ copilot.sessions.length }}
        </UiChip>
      </UiTab>
      <UiTab value="queries" class="text-xs font-bold">
        <UiIcon icon="mdi-code-braces" size="16" class="mr-1" />
        Requêtes SQL
        <UiChip v-if="copilot.history.length" size="x-small" variant="tonal" class="ml-1">
          {{ copilot.history.length }}
        </UiChip>
      </UiTab>
    </UiTabs>

    <UiWindow v-model="activeTab">
      <!-- Onglet Sessions -->
      <UiWindowItem value="sessions">
        <div class="flex items-center justify-between mb-3">
          <UiBtn
            size="small"
            variant="tonal"
            color="primary"
            prepend-icon="mdi-plus"
            block
            rounded="lg"
            @click="handleNewSession"
          >
            Nouvelle discussion
          </UiBtn>
        </div>

        <UiAlert v-if="copilot.sessionsError" type="error" variant="tonal" density="compact" class="mb-3">
          {{ copilot.sessionsError }}
        </UiAlert>

        <div v-if="copilot.loadingSessions && !copilot.sessions.length" class="text-center py-6">
          <UiProgressCircular indeterminate color="primary" size="28" class="mb-2" />
          <p class="text-xs text-muted-foreground">Chargement des sessions...</p>
        </div>

        <div v-else-if="!copilot.sessions.length" class="text-center py-6 text-muted-foreground">
          <UiIcon icon="mdi-chat-outline" size="40" class="mb-2 opacity-50" />
          <p class="text-sm font-medium">Aucune session enregistrée</p>
          <p class="text-xs">Vos conversations s'afficheront ici automatiquement.</p>
        </div>

        <UiList v-else lines="two" class="sessions-list p-0" bg-color="transparent">
          <UiListItem
            v-for="session in copilot.sessions"
            :key="session.id"
            :active="session.id === copilot.currentSessionId"
            rounded="lg"
            class="mb-2 session-item"
            :class="{ 'session-active': session.id === copilot.currentSessionId }"
            @click="handleSelectSession(session.id)"
          >
            <template #prepend>
              <UiIcon
                :icon="session.id === copilot.currentSessionId ? 'mdi-chat-processing' : 'mdi-chat-outline'"
                :color="session.id === copilot.currentSessionId ? 'primary' : undefined"
                size="20"
              />
            </template>

            <UiListItemTitle class="font-medium truncate session-title">
              {{ session.title || 'Discussion sans titre' }}
            </UiListItemTitle>

            <UiListItemSubtitle class="flex items-center gap-1 mt-1 text-xs">
              <span>{{ formatDate(session.updatedAt) }}</span>
              <span>•</span>
              <span>{{ session.messageCount }} msg</span>
              <UiChip
                v-if="session.id === copilot.currentSessionId"
                size="x-small"
                color="primary"
                variant="flat"
                class="ml-auto"
              >
                En cours
              </UiChip>
            </UiListItemSubtitle>

            <template #append>
              <UiBtn
                icon="mdi-trash-can-outline"
                size="x-small"
                variant="text"
                color="error"
                title="Supprimer cette discussion"
                @click.stop="copilot.deleteSession(session.id)"
              />
            </template>
          </UiListItem>
        </UiList>
      </UiWindowItem>

      <!-- Onglet Requêtes SQL -->
      <UiWindowItem value="queries">
        <UiAlert v-if="copilot.historyError" type="error" variant="tonal" density="compact" class="mb-3">
          {{ copilot.historyError }}
        </UiAlert>

        <div v-if="copilot.loadingHistory && !copilot.history.length" class="text-center py-6">
          <UiProgressCircular indeterminate color="primary" size="28" class="mb-2" />
          <p class="text-xs text-muted-foreground">Chargement des requêtes...</p>
        </div>

        <UiList v-else-if="copilot.history.length" lines="three" border rounded="lg" class="p-0">
          <UiListItem
            v-for="item in copilot.history"
            :key="item.id"
            :title="item.question"
            :subtitle="formatDate(item.createdAt)"
            class="query-item"
          >
            <template #append>
              <UiChip size="x-small" variant="tonal">{{ t('history.sql') }}</UiChip>
            </template>
            <div class="text-xs mt-1 sql-preview">{{ item.sql }}</div>
          </UiListItem>
        </UiList>

        <UiAlert v-else type="info" variant="tonal" density="compact">
          {{ t('history.empty') }}
        </UiAlert>
      </UiWindowItem>
    </UiWindow>
  </UiCard>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useCopilotStore } from '../../stores/copilot.store';

const emit = defineEmits<{
  'session-selected': [sessionId: string];
}>();

const copilot = useCopilotStore();
const { t } = useI18n();
const activeTab = ref<'sessions' | 'queries'>('sessions');

onMounted(() => {
  void copilot.loadSessions();
  void copilot.fetchHistory();
});

const refreshAll = () => {
  void copilot.loadSessions();
  void copilot.fetchHistory();
};

const handleNewSession = async () => {
  await copilot.createNewSession();
};

const handleSelectSession = async (sessionId: string) => {
  await copilot.switchSession(sessionId);
  emit('session-selected', sessionId);
};

const formatDate = (value: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (isNaN(date.getTime())) return value;
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  if (isToday) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { day: '2-digit', month: '2-digit' }) + ' ' +
    date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};
</script>

<style scoped>
.history-card {
  background: var(--askme-sidebar-bg) !important;
  border-color: var(--askme-border) !important;
}

.session-item {
  border: 1px solid var(--askme-border);
  transition: all 0.18s ease;
  cursor: pointer;
}

.session-item:hover {
  background: color-mix(in oklch, var(--primary) 8%, transparent) !important;
  border-color: color-mix(in oklch, var(--primary) 30%, transparent);
}

.session-item.session-active {
  border-color: var(--askme-primary) !important;
  background: color-mix(in oklch, var(--primary) 12%, transparent) !important;
}

.session-title {
  font-size: 13px;
  color: var(--askme-ink);
}

.sql-preview {
  opacity: 0.8;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 340px;
  font-family: monospace;
}

</style>
