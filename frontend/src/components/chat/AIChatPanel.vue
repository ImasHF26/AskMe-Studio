<template>
  <section class="chatgpt-workspace">
    <header class="chat-header-bar">
      <div class="chat-header-left">
        <UiBtn
          v-if="fromWorkflow"
          size="small"
          variant="tonal"
          prepend-icon="mdi-arrow-left"
          class="mr-2"
          to="/datasources?step=ask"
        >
          Retour workflow
        </UiBtn>
        <UiBtn
          size="small"
          variant="tonal"
          color="primary"
          prepend-icon="mdi-plus"
          class="new-chat-btn"
          @click="startNewConversation"
        >
          Nouvelle discussion
        </UiBtn>
        <UiBtn
          size="small"
          variant="text"
          prepend-icon="mdi-history"
          class="history-btn"
          @click="openSessionsDialog"
        >
          Historique
          <UiChip v-if="copilot.sessions.length" size="x-small" color="primary" variant="flat" class="ml-1">
            {{ copilot.sessions.length }}
          </UiChip>
        </UiBtn>
      </div>

      <div class="chat-header-right">
        <span class="session-label truncate hidden md:inline" :title="currentSessionTitle">
          <UiIcon icon="mdi-chat-processing-outline" size="14" class="mr-1 opacity-70" />
          {{ currentSessionTitle }}
        </span>

        <UiSelect
          v-model="selectedTextToSqlProvider"
          :items="copilot.textToSqlProviderItems"
          item-title="label"
          item-value="value"
          density="compact"
          variant="solo-filled"
          hide-details
          menu-icon="mdi-chevron-down"
          prepend-inner-icon="mdi-brain"
          aria-label="Choix LLM"
          class="provider-combo ml-2"
        />
        <UiTooltip v-if="copilot.providerModelConfig" location="bottom">
          <template #activator="{ props }">
            <UiIcon v-bind="props" icon="mdi-information-outline" size="18" class="ml-1" />
          </template>
          <span>Modèle de narration : {{ copilot.narrationModelLabel }}</span>
        </UiTooltip>
      </div>
    </header>

    <UiAlert v-if="copilot.providerModelConfigError" type="warning" variant="tonal" density="compact" class="m-3">
      {{ copilot.providerModelConfigError }}
    </UiAlert>

    <nav
      v-if="promptNavigationItems.length"
      class="message-toc"
      aria-label="Navigation des messages"
    >
      <button
        v-for="(item, index) in promptNavigationItems"
        :key="item.id"
        type="button"
        class="message-toc-dot"
        :class="{ active: activeMessageId === item.id }"
        :aria-label="`Message ${index + 1}`"
        :title="item.label"
        @click="scrollToMessage(item.id)"
      />
    </nav>

    <div
      ref="threadRef"
      class="chat-thread"
      :class="{ empty: !displayedMessages.length }"
      @scroll.passive="handleThreadScroll"
    >
      <div v-if="!displayedMessages.length" class="welcome-state">
        <img class="ai-orb" :src="logoSrc" alt="AskMe Studio" />
        <div class="copilot-context">
          <p class="eyebrow">{{ t('chat.copilot') }}</p>
          <UiChip size="small" color="primary" variant="tonal">{{ t('chat.workspaceActive') }}</UiChip>
        </div>
        <h2>{{ t('chat.welcomeTitle') }}</h2>
        <span class="welcome-copy">
          {{ t('chat.welcomeCopy') }}
        </span>
        <WelcomeHome
          :source="datasource.selected"
          :stats="sourceLayer ? layerStats(sourceLayer) : null"
          :loading="sourceLayerLoading"
          :sessions="recentSessions"
          :total-sessions="copilot.sessions.filter((s) => s.messageCount > 0).length"
          :pinned="pinnedWidgets"
          :pinned-board-id="pinnedBoard?.id"
          @resume="selectSession"
          @all-sessions="openSessionsDialog"
        />

      </div>

      <div v-else class="message-list">
        <article
          v-for="message in displayedMessages"
          :key="message.id"
          :ref="(el) => setMessageRef(message.id, el)"
          class="chat-message"
          :class="message.role"
        >
          <div class="avatar">
            <UiIcon :icon="message.role === 'user' ? 'mdi-account' : 'mdi-creation'" size="18" />
          </div>
          <div class="bubble">
            <div class="message-meta">
              <span>{{ message.role === 'user' ? t('chat.user') : t('chat.copilot') }}</span>
              <UiChip v-if="message.role === 'assistant'" size="x-small" color="primary" variant="tonal">
                {{ t('chat.workspaceActive') }}
              </UiChip>
              <UiBtn
                v-if="message.answerInfo"
                class="answer-info-trigger"
                icon="mdi-information-outline"
                size="x-small"
                variant="text"
                :aria-label="`Afficher les informations de la réponse AskMe`"
                @click="openAnswerInfo(message)"
              />
            </div>
            <p>{{ message.text }}</p>

            <div v-if="shouldShowResult(message)" class="answer-visual">
              <div class="visual-header">
                <div>
                  <strong>{{ getVisualTitle(message) }}</strong>
                  <span>{{ getVisualReasoning(message) }}</span>
                </div>
                <UiChip size="x-small" color="primary" variant="tonal">
                  {{ getConfidencePercent(message) }}
                </UiChip>
              </div>

              <UiAlert
                v-if="getMessageWarnings(message).length"
                type="info"
                variant="tonal"
                density="compact"
                class="result-warning"
              >
                {{ getMessageWarnings(message)[0] }}
              </UiAlert>

              <ChartWidget
                v-if="getMessageRows(message).length"
                :key="`chart_${message.id}`"
                :columns="getMessageColumns(message)"
                :rows="getMessageRows(message)"
                :chart-type="getMessageChartType(message)"
                :reason="getMessageResult(message)?.chartReason || message.answerInfo?.chartReason"
                :question="message.answerInfo?.question"
              >
                <template #actions>
                  <PinChartActions
                    v-if="message.answerInfo?.datasourceId && message.answerInfo.sql"
                    :message-id="message.id"
                    :narrative="message.text"
                    :info="message.answerInfo"
                    :columns="getMessageColumns(message)"
                    :rows="getMessageRows(message)"
                    :chart-type="getMessageChartType(message)"
                  />
                </template>
              </ChartWidget>
            </div>
            <div v-if="message.answerInfo?.traceId" class="answer-feedback">
              <span>{{ message.answerInfo.feedbackScore ? 'Merci pour votre évaluation.' : 'Cette réponse vous a-t-elle aidé ?' }}</span>
              <UiBtn
                icon="mdi-thumb-up-outline"
                size="x-small"
                variant="text"
                :color="message.answerInfo.feedbackScore === 1 ? 'teal' : undefined"
                :loading="feedbackSubmittingTraceId === message.answerInfo.traceId"
                :disabled="feedbackSubmittingTraceId !== null"
                aria-label="Réponse utile"
                @click="submitAnswerFeedback(message, 1)"
              />
              <UiBtn
                icon="mdi-thumb-down-outline"
                size="x-small"
                variant="text"
                :color="message.answerInfo.feedbackScore === -1 ? 'red' : undefined"
                :loading="feedbackSubmittingTraceId === message.answerInfo.traceId"
                :disabled="feedbackSubmittingTraceId !== null"
                aria-label="Réponse non utile"
                @click="submitAnswerFeedback(message, -1)"
              />
            </div>
            <UiAlert v-if="feedbackErrorForMessage === message.id" type="error" variant="tonal" density="compact">
              Le feedback n’a pas pu être enregistré. Réessayez.
            </UiAlert>
          </div>
        </article>
      </div>

      <div v-if="copilot.loading" class="thinking-row">
        <div class="avatar">
          <UiIcon icon="mdi-creation" size="18" />
        </div>
        <div class="thinking-bubble">
          <div class="thinking-head">
            <span />
            <span />
            <span />
            <strong>{{ t('chat.thinking') }}</strong>
          </div>
          <PipelineSteps class="thinking-steps" :steps="copilot.steps" live />
        </div>
      </div>

      <div ref="bottomRef" class="thread-bottom-anchor" aria-hidden="true" />
    </div>

    <UiBtn
      v-if="showScrollToBottom"
      class="scroll-bottom-btn"
      color="primary"
      variant="flat"
      size="small"
      prepend-icon="mdi-arrow-down"
      @click="scrollToBottom"
    >
      Revenir en bas
    </UiBtn>

    <UiAlert v-if="copilot.error" type="error" variant="tonal" density="comfortable" class="chat-alert">
      {{ copilot.error }}
    </UiAlert>

    <AskMeChatComposer
      v-model="question"
      class="composer-shell"
      :loading="copilot.loading"
      :datasource-label="datasourceLabel"
      :suggestions="presets"
      :placeholder="t('chat.placeholder')"
      @submit="submit"
      @open-datasource="emit('open-datasource')"
      @attach="handleAttach"
    />

    <UiDialog v-model="infoDialogOpen" max-width="940" scrollable>
      <UiCard v-if="selectedAnswerInfo" class="answer-info-card">
        <div class="answer-info-hero">
          <div>
            <span class="eyebrow">AskMe Response Inspector</span>
            <h3>Informations sur la réponse</h3>
            <p>{{ selectedAnswerInfo.question }}</p>
          </div>
          <UiBtn icon="mdi-close" variant="text" @click="infoDialogOpen = false" />
        </div>

        <UiCardText class="answer-info-body">
          <div class="info-metrics">
            <div class="info-metric">
              <span>Statut</span>
              <strong>{{ STATUS_LABELS[selectedAnswerInfo.status || 'ok'] || selectedAnswerInfo.status }}</strong>
            </div>
            <div class="info-metric">
              <span>Confiance</span>
              <strong>{{ formatPercent(selectedAnswerInfo.confidence) }}</strong>
            </div>
            <div class="info-metric">
              <span>Affichage</span>
              <strong>{{ chartTypeTitle(selectedAnswerInfo.chartType) }}</strong>
            </div>
            <div class="info-metric">
              <span>Exécution</span>
              <strong>{{ selectedAnswerInfo.executionMs ?? 0 }} ms</strong>
            </div>
            <div class="info-metric">
              <span>Lignes</span>
              <strong>{{ selectedAnswerInfo.rowsCount ?? 0 }}</strong>
            </div>
          </div>

          <section class="info-section">
            <div class="section-title">
              <UiIcon icon="mdi-brain" size="18" />
              <strong>Raisonnement</strong>
            </div>
            <p>{{ selectedAnswerInfo.reasoning || 'Aucun raisonnement détaillé fourni.' }}</p>
          </section>

          <section v-if="selectedAnswerInfo.steps?.length" class="info-section">
            <div class="section-title">
              <ListChecks class="size-[18px]" aria-hidden="true" />
              <strong>Étapes du pipeline</strong>
            </div>
            <PipelineSteps :steps="selectedAnswerInfo.steps" />
          </section>

          <section class="info-section">
            <div class="section-title">
              <UiIcon icon="mdi-database-search" size="18" />
              <strong>Entités utilisées</strong>
            </div>
            <div v-if="selectedAnswerInfo.usedEntities?.length" class="entity-list">
              <UiChip
                v-for="entity in selectedAnswerInfo.usedEntities"
                :key="`${entity.type}-${entity.name}-${entity.technicalName || ''}`"
                size="small"
                color="primary"
                variant="tonal"
              >
                {{ entity.type }} · {{ entity.name }}
              </UiChip>
            </div>
            <p v-else>Aucune entité sémantique détaillée n’a été retournée.</p>
          </section>

          <section class="info-section sql-section">
            <div class="section-title">
              <UiIcon icon="mdi-code-braces" size="18" />
              <strong>Requête SQL générée</strong>
              <UiSpacer />
              <UiBtn
                size="small"
                variant="tonal"
                color="primary"
                :prepend-icon="sqlCopied ? 'mdi-check' : 'mdi-content-copy'"
                @click="copySql"
              >
                {{ sqlCopied ? 'Copié' : 'Copier SQL' }}
              </UiBtn>
            </div>
            <pre><code>{{ selectedAnswerInfo.sql || '-- Aucun SQL généré.' }}</code></pre>
          </section>

          <section v-if="selectedAnswerInfo.warnings?.length" class="info-section">
            <div class="section-title">
              <UiIcon icon="mdi-alert-circle-outline" size="18" />
              <strong>Avertissements</strong>
            </div>
            <div class="warning-list">
              <UiAlert
                v-for="warning in formatWarnings(selectedAnswerInfo.warnings)"
                :key="warning"
                type="info"
                variant="tonal"
                density="compact"
              >
                {{ warning }}
              </UiAlert>
            </div>
          </section>

          <section class="info-section">
            <div class="section-title">
              <UiIcon icon="mdi-source-branch" size="18" />
              <strong>Provenance</strong>
            </div>
            <div class="provenance-grid">
              <span>Datasource</span>
              <strong>{{ selectedAnswerInfo.datasourceId || selectedAnswerInfo.provenance?.datasourceId || 'N/A' }}</strong>
              <span>Table</span>
              <strong>{{ selectedAnswerInfo.provenance?.table?.businessName || 'N/A' }}</strong>
              <span>SQL validé</span>
              <strong>{{ selectedAnswerInfo.provenance?.sqlValidated ? 'Oui' : 'Non' }}</strong>
              <span>Origine</span>
              <strong>{{ answerSourceLabel(selectedAnswerInfo.answerSource) }}</strong>
              <span>Colonnes</span>
              <strong>{{ selectedAnswerInfo.columns?.join(', ') || 'N/A' }}</strong>
            </div>
          </section>
        </UiCardText>
      </UiCard>
    </UiDialog>

    <UiDialog v-model="sessionsDialogOpen" max-width="600" scrollable>
      <UiCard class="sessions-dialog-card" rounded="xl">
        <UiCardTitle class="flex items-center justify-between p-4">
          <div class="flex items-center gap-2">
            <UiIcon icon="mdi-history" color="primary" />
            <span class="text-lg font-semibold font-bold">Historique des sessions</span>
          </div>
          <UiBtn icon="mdi-close" variant="text" size="small" @click="sessionsDialogOpen = false" />
        </UiCardTitle>
        <UiDivider />
        <UiCardText class="p-4" style="max-height: 440px;">
          <div v-if="copilot.loadingSessions" class="text-center py-6 text-muted-foreground">
            <UiProgressCircular indeterminate color="primary" size="32" class="mb-2" />
            <p>Chargement des sessions...</p>
          </div>
          <div v-else-if="!copilot.sessions.length" class="text-center py-8 text-muted-foreground">
            <UiIcon icon="mdi-chat-outline" size="48" class="mb-2 opacity-50" />
            <p class="text-base font-medium">Aucune session enregistrée</p>
            <p class="text-xs">Vos conversations s'enregistreront automatiquement au fil de vos questions.</p>
          </div>
          <UiList v-else lines="two" class="sessions-list p-0" bg-color="transparent">
            <UiListItem
              v-for="session in copilot.sessions"
              :key="session.id"
              :active="session.id === copilot.currentSessionId"
              rounded="lg"
              class="mb-2 session-item"
              @click="selectSession(session.id)"
            >
              <template #prepend>
                <UiIcon
                  :icon="session.id === copilot.currentSessionId ? 'mdi-chat-processing' : 'mdi-chat-outline'"
                  :color="session.id === copilot.currentSessionId ? 'primary' : undefined"
                />
              </template>
              <UiListItemTitle class="font-medium truncate">
                {{ session.title }}
              </UiListItemTitle>
              <UiListItemSubtitle class="flex items-center gap-2 mt-1 text-xs">
                <span>{{ formatDate(session.updatedAt) }}</span>
                <span>•</span>
                <span>{{ session.messageCount }} message(s)</span>
              </UiListItemSubtitle>
              <template #append>
                <UiBtn
                  icon="mdi-trash-can-outline"
                  size="small"
                  variant="text"
                  color="error"
                  title="Supprimer cette discussion"
                  @click.stop="confirmDeleteSession(session.id)"
                />
              </template>
            </UiListItem>
          </UiList>
        </UiCardText>
        <UiDivider />
        <UiCardActions class="p-4">
          <UiBtn
            prepend-icon="mdi-plus"
            color="primary"
            variant="flat"
            block
            rounded="lg"
            @click="startNewConversationFromDialog"
          >
            Démarrer une nouvelle discussion
          </UiBtn>
        </UiCardActions>
      </UiCard>
    </UiDialog>
  </section>
</template>

<script setup lang="ts">
import { ListChecks } from '@lucide/vue';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { themeMode } from '@/composables/useAppTheme';
import { useCopilotStore } from '../../stores/copilot.store';
import { useDashboardStore } from '../../stores/dashboard.store';
import { useDatasourceStore } from '../../stores/datasource.store';
import type { ChatMessage, QueryExecuteResponse, SemanticLayer, TextToSqlProvider } from '../../types';
import { apiClient } from '../../services/api/client';
import { isPinnedBoard } from '../../lib/pinned-chart';
import { layerStats, welcomeSuggestions } from '../../lib/welcome';
import WelcomeHome from './WelcomeHome.vue';
import ChartWidget from '../dashboard/ChartWidget.vue';
import { chartTypeTitle, type ChartType } from '../../lib/chart';
import AskMeChatComposer from './AskMeChatComposer.vue';
import PinChartActions from './PinChartActions.vue';
import PipelineSteps from './PipelineSteps.vue';

const props = withDefaults(
  defineProps<{
    hasHistoryDrawer?: boolean;
  }>(),
  {
    hasHistoryDrawer: false
  }
);

const route = useRoute();
const fromWorkflow = computed(() => route?.query?.from === 'workflow');
const { t, tm, locale } = useI18n();
const copilot = useCopilotStore();
const datasource = useDatasourceStore();
const dashboards = useDashboardStore();

const selectedTextToSqlProvider = computed<TextToSqlProvider>({
  get: () => copilot.textToSqlProvider,
  set: (provider) => copilot.setTextToSqlProvider(provider)
});
const emit = defineEmits<{
  'open-datasource': [];
  'open-history': [];
  attach: [files: File[]];
}>();

const question = ref('');
const threadRef = ref<HTMLElement | null>(null);
const bottomRef = ref<HTMLElement | null>(null);
const infoDialogOpen = ref(false);
const selectedInfoMessage = ref<ChatMessage | null>(null);
const feedbackSubmittingTraceId = ref<string | null>(null);
const feedbackErrorForMessage = ref('');
const sqlCopied = ref(false);
const activeMessageId = ref('');
const showScrollToBottom = ref(false);
const shouldStickToBottom = ref(true);
const messageElements = new Map<string, HTMLElement>();

const logoSrc = computed(() =>
  themeMode.value === 'light'
    ? '/assets/images/icon_charte_graphique_light.png'
    : '/assets/images/icon_charte_graphique_light.png'
);

// Couche sémantique de la source active : suggestions de l'accueil et carte « Votre source ».
const sourceLayer = ref<SemanticLayer | null>(null);
const sourceLayerLoading = ref(false);
watch(
  () => datasource.selectedId,
  async (id) => {
    sourceLayer.value = null;
    if (!id) return;
    sourceLayerLoading.value = true;
    try {
      const { data } = await apiClient.get<SemanticLayer>(`/semantic/${id}`);
      if (datasource.selectedId === id) sourceLayer.value = data;
    } catch {
      // Sans couche lisible, l'accueil garde les suggestions générales.
    } finally {
      if (datasource.selectedId === id) sourceLayerLoading.value = false;
    }
  },
  { immediate: true }
);

const presets = computed(() => {
  const fromSource = sourceLayer.value ? welcomeSuggestions(sourceLayer.value, String(locale.value)) : [];
  return fromSource.length ? fromSource : (tm('chat.suggestions') as string[]);
});
const recentSessions = computed(() =>
  copilot.sessions.filter((session) => session.id !== copilot.currentSessionId && session.messageCount > 0).slice(0, 3)
);
const pinnedBoard = computed(() => dashboards.items.find((board) => isPinnedBoard(board, datasource.selectedId)));
const pinnedWidgets = computed(() => (pinnedBoard.value?.widgets || []).slice(-3).reverse().map((w) => ({ id: w.id, title: w.title })));

const displayedMessages = computed(() => copilot.messages);
const datasourceLabel = computed(() => datasource.selected?.name || t('chat.selectDatasource'));
const resultColumns = computed(() => copilot.result?.columns || []);
const resultRows = computed(() => copilot.result?.rows || []);
const resultWarnings = computed(() => copilot.result?.warnings || []);
const visualTitle = computed(() => (copilot.result?.chartType === 'table' ? 'Tableau de résultats' : 'Visualisation générée'));
const selectedAnswerInfo = computed(() => selectedInfoMessage.value?.answerInfo);
const formatWarnings = (warnings: string[] = []) =>
  Array.from(new Set(warnings.map((warning) => {
    const table = warning.match(/table\s+['"`]([^'"`]+)['"`]\s+absente du contexte sémantique/i);
    if (table) {
      return `La table « ${table[1]} » n’est pas déclarée dans la couche sémantique de cette source. Vérifiez la source sélectionnée ou ajoutez cette table au modèle métier.`;
    }

    const column = warning.match(/colonne\s+['"`]([^'"`]+)['"`]\s+non définie dans les tables disponibles/i);
    if (column) {
      return `La colonne « ${column[1]} » n’est pas connue dans le modèle métier de cette source. Vérifiez son nom ou ajoutez-la à la couche sémantique.`;
    }

    if (/a retourné cannot_answer|returned cannot_answer/i.test(warning)) {
      return 'Le modèle n’a pas trouvé dans la couche sémantique les informations nécessaires pour répondre.';
    }

    if (/planificateur sémantique de secours|requête de secours/i.test(warning)) {
      return 'La requête proposée par le modèle n’a pas pu être utilisée. AskMe a créé une requête de secours à partir de la couche sémantique ; certains détails peuvent donc manquer.';
    }

    if (/narration générée par llm à partir des lignes exécutées et validées uniquement/i.test(warning)) {
      return 'Le résumé est fondé uniquement sur les résultats SQL vérifiés.';
    }

    return warning;
  })));
const promptNavigationItems = computed(() =>
  displayedMessages.value
    .filter((message) => message.role === 'user')
    .map((message, index) => ({
      id: message.id,
      label: `Message ${index + 1}: ${message.text.slice(0, 72)}`
    }))
);

const setMessageRef = (id: string, element: unknown) => {
  if (element instanceof HTMLElement) {
    messageElements.set(id, element);
    return;
  }
  messageElements.delete(id);
};

const isNearThreadBottom = () => {
  const thread = threadRef.value;
  if (!thread) return true;
  return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 140;
};

const updateActiveMessage = () => {
  const thread = threadRef.value;
  if (!thread || !promptNavigationItems.value.length) {
    activeMessageId.value = '';
    return;
  }

  const threadTop = thread.getBoundingClientRect().top;
  let current = promptNavigationItems.value[0]?.id || '';
  for (const item of promptNavigationItems.value) {
    const element = messageElements.get(item.id);
    if (!element) continue;
    if (element.getBoundingClientRect().top - threadTop <= 120) {
      current = item.id;
    }
  }
  activeMessageId.value = current;
};

const syncScrollState = () => {
  const nearBottom = isNearThreadBottom();
  shouldStickToBottom.value = nearBottom;
  showScrollToBottom.value = displayedMessages.value.length > 0 && !nearBottom;
  updateActiveMessage();
};

const scrollToBottom = async () => {
  await nextTick();
  const elements = Array.from(messageElements.values());
  const target = bottomRef.value || elements[elements.length - 1];
  target?.scrollIntoView({
    behavior: 'smooth',
    block: 'end'
  });
  window.setTimeout(syncScrollState, 280);
};

const scrollToMessage = async (messageId: string) => {
  await nextTick();
  const target = messageElements.get(messageId);
  if (!target) return;
  target.scrollIntoView({
    behavior: 'smooth',
    block: 'start'
  });
  activeMessageId.value = messageId;
  window.setTimeout(syncScrollState, 280);
};

const handleThreadScroll = () => {
  syncScrollState();
};

const submit = async (value?: string) => {
  const text = (value || question.value).trim();
  if (!text || copilot.loading) return;
  question.value = '';
  shouldStickToBottom.value = true;
  await copilot.runQuestion(text, datasource.selectedId || undefined);
};

const sessionsDialogOpen = ref(false);

const openSessionsDialog = async () => {
  await copilot.loadSessions();
  if (props.hasHistoryDrawer) {
    emit('open-history');
  } else {
    sessionsDialogOpen.value = true;
  }
};

const startNewConversation = () => {
  copilot.createNewSession();
};

const startNewConversationFromDialog = () => {
  startNewConversation();
  sessionsDialogOpen.value = false;
};

const selectSession = async (sessionId: string) => {
  await copilot.switchSession(sessionId);
  sessionsDialogOpen.value = false;
  await scrollToBottom();
};

const confirmDeleteSession = async (sessionId: string) => {
  await copilot.deleteSession(sessionId);
};


const answerSourceLabel = (source?: string) =>
  source === 'llm'
    ? 'Modèle IA (SQL validé)'
    : source === 'heuristic'
      ? 'Requête de secours (à vérifier)'
      : source === 'memory'
        ? 'Conversation précédente'
        : 'N/A';

const currentSessionTitle = computed(() => {
  const current = copilot.sessions.find((s) => s.id === copilot.currentSessionId);
  if (current) return current.title;
  const firstUser = displayedMessages.value.find((m) => m.role === 'user');
  return firstUser?.text ? firstUser.text.slice(0, 36) : 'Nouvelle session';
});

const formatDate = (isoString?: string) => {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return isoString;
  }
};

onMounted(async () => {
  void dashboards.fetchAll(); // état « épinglé » des graphiques et liste des tableaux
  await copilot.loadProviderModelConfig();
  await copilot.loadCurrentSession();
  await copilot.loadSessions();
});

const handleAttach = (files: File[]) => {
  emit('attach', files);
};

const openAnswerInfo = (message: ChatMessage) => {
  selectedInfoMessage.value = message;
  sqlCopied.value = false;
  infoDialogOpen.value = true;
};

const submitAnswerFeedback = async (message: ChatMessage, score: 1 | -1) => {
  const traceId = message.answerInfo?.traceId;
  if (!traceId || feedbackSubmittingTraceId.value) return;

  feedbackSubmittingTraceId.value = traceId;
  feedbackErrorForMessage.value = '';
  try {
    await copilot.submitFeedback(traceId, score);
    if (message.answerInfo) message.answerInfo.feedbackScore = score;
    await copilot.persistActiveSession(message.answerInfo?.datasourceId);
  } catch {
    feedbackErrorForMessage.value = message.id;
  } finally {
    feedbackSubmittingTraceId.value = null;
  }
};

const copySql = async () => {
  const sql = selectedAnswerInfo.value?.sql || '';
  if (!sql) return;
  await navigator.clipboard?.writeText(sql);
  sqlCopied.value = true;
  window.setTimeout(() => {
    sqlCopied.value = false;
  }, 1600);
};

const STATUS_LABELS: Record<string, string> = { ok: 'Réussi', cannot_answer: 'Sans réponse', error: 'Erreur' };

const formatPercent = (value?: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'N/A';
  return `${Math.round(value * 100)}%`;
};

const getMessageResult = (message: ChatMessage): QueryExecuteResponse | null => {
  if (message.result) return message.result;
  const lastAssistant = [...displayedMessages.value].reverse().find((item) => item.role === 'assistant');
  if (copilot.result && lastAssistant?.id === message.id) return copilot.result;
  return null;
};

const shouldShowResult = (message: ChatMessage) => {
  if (message.role !== 'assistant') return false;
  const res = getMessageResult(message);
  return Boolean(res && res.rows && res.rows.length > 0);
};

const getVisualTitle = (message: ChatMessage) => {
  const res = getMessageResult(message);
  return res?.chartType === 'table' ? 'Tableau de résultats' : 'Visualisation générée';
};

const getVisualReasoning = (message: ChatMessage) => {
  return message.answerInfo?.reasoning || copilot.reasoning;
};

const getConfidencePercent = (message: ChatMessage) => {
  const res = getMessageResult(message);
  const conf = res?.confidence ?? message.answerInfo?.confidence ?? copilot.confidence ?? 1;
  return `${Math.round(conf * 100)}%`;
};

const getMessageWarnings = (message: ChatMessage) => {
  const res = getMessageResult(message);
  return res?.warnings || message.answerInfo?.warnings || [];
};

const getMessageRows = (message: ChatMessage) => {
  const res = getMessageResult(message);
  return res?.rows?.length
    ? (res.rows as Array<Record<string, string | number | null>>)
    : message.answerInfo?.rows || [];
};

const getMessageColumns = (message: ChatMessage) => {
  const res = getMessageResult(message);
  return res?.columns?.length ? res.columns : message.answerInfo?.columns || [];
};

const getMessageChartType = (message: ChatMessage) => {
  const res = getMessageResult(message);
  return (res?.chartType || message.answerInfo?.chartType || 'table') as ChartType;
};

watch(
  () => [copilot.messages.length, copilot.loading],
  async () => {
    await nextTick();
    const lastMessage = displayedMessages.value[displayedMessages.value.length - 1];
    const mustRevealBottom = copilot.loading || lastMessage?.role === 'assistant';
    if (mustRevealBottom || shouldStickToBottom.value || isNearThreadBottom()) {
      await scrollToBottom();
    } else {
      syncScrollState();
    }
  },
  { flush: 'post' }
);

watch(
  displayedMessages,
  async () => {
    await nextTick();
    for (const id of Array.from(messageElements.keys())) {
      if (!displayedMessages.value.some((message) => message.id === id)) {
        messageElements.delete(id);
      }
    }
    syncScrollState();
  }
);
</script>

<style scoped>
.chat-header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--askme-border);
  background: var(--askme-surface);
  min-height: 48px;
  z-index: 2;
}

.chat-header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.chat-header-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.provider-combo {
  width: 210px;
  flex: 0 0 210px;
}

.session-label {
  font-size: 12px;
  color: var(--askme-muted);
  font-weight: 500;
  max-width: 260px;
}

.session-item {
  cursor: pointer;
  border: 1px solid var(--askme-border);
  transition: all 0.2s ease;
}

.session-item:hover {
  background: var(--accent);
  border-color: var(--askme-border-strong);
}

.sessions-dialog-card {
  background: var(--askme-surface) !important;
  border: 1px solid var(--askme-border);
}

.chatgpt-workspace {
  --chat-composer-clearance: 16.5rem;
  position: relative;
  height: calc(100vh - 116px);
  max-width: 980px;
  width: 100%;
  margin: 0 auto;
  overflow: hidden;
  padding-bottom: var(--chat-composer-clearance);
}

.chat-thread {
  height: calc(100vh - 116px - var(--chat-composer-clearance));
  min-height: 0;
  max-height: calc(100vh - 116px - var(--chat-composer-clearance));
  overflow-y: auto;
  padding: 3.375rem 0.625rem 1.5rem;
  border: 0;
  background: transparent;
  box-shadow: none;
  scroll-behavior: smooth;
  scroll-padding-bottom: 1.5rem;
}

.message-toc {
  position: fixed;
  top: 50%;
  right: 10vw;
  z-index: 18;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  width: 2.25rem;
  max-height: 50lvh;
  overflow-y: auto;
  padding: 0.25rem 0;
  transform: translateY(-50%);
  scrollbar-width: none;
}

.message-toc::-webkit-scrollbar {
  display: none;
}

.message-toc-dot {
  width: 1.125rem;
  height: 0.1875rem;
  flex: 0 0 auto;
  border: 0;
  border-radius: 999px;
  background: rgba(30, 41, 59, 0.28);
  cursor: pointer;
  transition: width 160ms ease, height 160ms ease, background 160ms ease, transform 160ms ease;
}

.message-toc-dot:hover {
  width: 1.5rem;
  background: color-mix(in oklch, var(--primary) 58%, transparent);
}

.message-toc-dot.active {
  width: 1.75rem;
  height: 0.25rem;
  background: var(--primary);
  box-shadow: 0 0 0 0.1875rem color-mix(in oklch, var(--primary) 12%, transparent);
}

.chat-thread.empty {
  display: grid;
  place-items: center;
}

.welcome-state {
  max-width: 740px;
  display: grid;
  justify-items: center;
  gap: 14px;
  text-align: center;
  animation: askme-rise 420ms ease both;
}

.eyebrow,
.welcome-state h2,
.welcome-copy {
  margin: 0;
}

.copilot-context {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
}

.eyebrow {
  color: var(--askme-secondary);
  font-size: 0.75rem;
  font-weight: 900;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.welcome-state h2 {
  color: var(--askme-ink);
  font-size: clamp(1.875rem, 5vw, 3.375rem);
  line-height: 1.04;
  letter-spacing: 0;
}

.welcome-copy {
  max-width: 620px;
  color: var(--askme-muted);
  font-size: 1rem;
  line-height: 1.65;
}

.ai-orb {
  width: 72px;
  height: 72px;
  display: grid;
  place-items: center;
  border-radius: 999px;
  background: radial-gradient(circle, color-mix(in oklch, var(--primary) 22%, transparent), color-mix(in oklch, var(--primary) 5.5%, transparent));
  box-shadow: 0 0 60px color-mix(in oklch, var(--primary) 28%, transparent);
}

.ai-orb span {
  width: 24px;
  height: 24px;
  border-radius: 999px;
  background: var(--askme-primary);
  animation: askme-pulse 2.2s ease-in-out infinite;
}

.message-list {
  display: grid;
  gap: 26px;
}

.chat-message,
.thinking-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr);
  gap: 12px;
  align-items: flex-start;
  min-width: 0;
}

.chat-message.user {
  max-width: 74%;
  margin-left: auto;
  grid-template-columns: minmax(0, 1fr) 36px;
}

.chat-message.user .avatar {
  grid-column: 2;
  grid-row: 1;
}

.chat-message.user .bubble {
  grid-column: 1;
  grid-row: 1;
  background: color-mix(in oklch, var(--primary) 10%, var(--card));
  border-color: color-mix(in oklch, var(--primary) 30%, var(--border));
}

.chat-message.assistant {
  max-width: min(96%, 1200px);
  width: 100%;
}

.chat-message.assistant .bubble {
  border-color: var(--border);
  background: var(--card);
}

.avatar {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border: 1px solid var(--askme-border);
  border-radius: 999px;
  color: var(--askme-primary);
  background: var(--askme-subtle-surface);
}

.bubble,
.thinking-bubble {
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  padding: 13px 15px;
  overflow: hidden;
  border: 1px solid var(--askme-border);
  border-radius: 8px;
  color: var(--askme-ink);
  background: var(--askme-subtle-surface);
  backdrop-filter: blur(18px);
}

.message-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 5px;
  color: var(--foreground);
  font-size: 0.875rem;
  font-weight: 700;
}

.answer-info-trigger {
  margin-inline-start: auto;
  color: var(--askme-muted);
}

.answer-info-trigger:hover {
  color: var(--askme-primary);
  background: color-mix(in oklch, var(--primary) 10%, transparent);
}

.answer-feedback {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
  color: var(--askme-muted);
  font-size: 0.8rem;
}

.answer-feedback span {
  margin-inline-end: 4px;
}

.bubble p {
  max-height: min(42vh, 24rem);
  margin: 0;
  overflow-y: auto;
  overflow-wrap: anywhere;
  color: var(--foreground);
  font-size: 1.0625rem;
  line-height: 1.72;
  white-space: pre-wrap;
  word-break: break-word;
  scrollbar-width: thin;
}

.bubble p::-webkit-scrollbar,
.answer-visual::-webkit-scrollbar {
  width: 0.375rem;
}

.bubble p::-webkit-scrollbar-thumb,
.answer-visual::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: color-mix(in oklch, var(--primary) 28%, transparent);
}

.answer-visual {
  display: grid;
  gap: 14px;
  width: 100%;
  max-width: 100%;
  margin-top: 14px;
  padding: 14px;
  box-sizing: border-box;
  overflow: visible;
  border: 1px solid var(--askme-border);
  border-radius: 8px;
  background: var(--askme-panel-gradient);
  box-shadow: var(--askme-shadow);
}

.visual-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.visual-header div {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.visual-header strong {
  color: var(--askme-ink);
  font-size: 1.125rem;
}

.visual-header span {
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--askme-muted);
  font-size: 0.875rem;
  line-height: 1.45;
}

.thinking-bubble {
  display: grid;
  gap: 10px;
  min-width: min(100%, 360px);
  color: var(--askme-muted);
  font-size: 0.9375rem;
}

.thinking-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.thinking-head > span {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: var(--askme-primary);
  animation: askme-pulse 1.4s ease-in-out infinite;
}

.thinking-head > span:nth-child(2) {
  animation-delay: 160ms;
}

.thinking-head > span:nth-child(3) {
  animation-delay: 320ms;
}

.chat-alert {
  position: fixed;
  left: calc(var(--shell-left, 0px) + (100vw - var(--shell-left, 0px)) / 2);
  bottom: 145px;
  z-index: 25;
  width: min(860px, calc(100vw - var(--shell-left, 0px) - 80px));
  transform: translateX(-50%);
}

.thread-bottom-anchor {
  width: 100%;
  height: 1.5rem;
}

.scroll-bottom-btn {
  position: fixed;
  left: calc(var(--shell-left, 0px) + (100vw - var(--shell-left, 0px)) / 2);
  bottom: calc(25px + var(--chat-composer-clearance));
  z-index: 26;
  transform: translateX(-50%);
  border-radius: 999px !important;
  background: var(--primary) !important;
  box-shadow: 0 1rem 2.5rem rgba(15, 23, 42, 0.18) !important;
}

.composer-shell {
  position: fixed;
  left: calc(var(--shell-left, 0px) + (100vw - var(--shell-left, 0px)) / 2);
  bottom: 25px;
  z-index: 24;
  width: min(60%, calc(100vw - var(--shell-left, 0px) - 140px));
  max-width: calc(100vw - var(--shell-left, 0px) - 140px);
  transform: translateX(-50%);
}

.answer-info-card {
  border: 0;
  border-radius: 0;
  color: var(--askme-ink);
  background:
    radial-gradient(circle at 12% 0%, color-mix(in oklch, var(--primary) 18%, transparent), transparent 34%),
    radial-gradient(circle at 90% 12%, color-mix(in oklch, var(--primary) 16%, transparent), transparent 32%),
    var(--askme-surface);
}

.answer-info-hero {
  display: flex;
  align-items: flex-start;
  flex-shrink: 0;
  justify-content: space-between;
  gap: 18px;
  padding: 20px 26px;
  border-bottom: 1px solid var(--askme-border);
  background: linear-gradient(135deg, rgba(255, 255, 255, 0.07), color-mix(in oklch, var(--primary) 6%, transparent));
}

.answer-info-hero h3,
.answer-info-hero p {
  margin: 0;
}

.answer-info-hero h3 {
  color: var(--askme-ink);
  font-size: 1.5rem;
  letter-spacing: 0;
}

.answer-info-hero p {
  max-width: 720px;
  margin-top: 8px;
  color: var(--askme-muted);
  font-size: 0.875rem;
  line-height: 1.55;
}

.answer-info-body {
  display: grid;
  gap: 16px;
  padding: 20px 26px 26px !important;
}

.info-metrics {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
}

.info-metric,
.info-section {
  border: 1px solid var(--askme-border);
  background: var(--askme-subtle-surface);
  backdrop-filter: blur(18px);
}

.info-metric {
  display: grid;
  gap: 4px;
  min-height: 76px;
  padding: 13px;
  border-radius: 18px;
}

.info-metric span,
.provenance-grid span {
  color: var(--askme-muted);
  font-size: 0.75rem;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.info-metric strong,
.provenance-grid strong {
  min-width: 0;
  overflow: hidden;
  color: var(--askme-ink);
  font-size: 1rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.info-section {
  display: grid;
  gap: 12px;
  padding: 16px;
  border-radius: 20px;
}

.info-section p {
  margin: 0;
  color: var(--askme-muted);
  font-size: 0.9375rem;
  line-height: 1.65;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--askme-primary);
}

.section-title strong {
  color: var(--askme-ink);
  font-size: 1rem;
}

.entity-list,
.warning-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.warning-list {
  display: grid;
}

.sql-section pre {
  max-height: 260px;
  margin: 0;
  overflow: auto;
  padding: 16px;
  border: 1px solid color-mix(in oklch, var(--primary) 16%, transparent);
  border-radius: 16px;
  color: var(--foreground);
  background: var(--muted);
}

.sql-section code {
  font-family: "JetBrains Mono", "Fira Code", monospace;
  font-size: 0.9375rem;
  line-height: 1.65;
  white-space: pre-wrap;
}

.provenance-grid {
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 9px 14px;
  align-items: center;
}

@media (max-width: 760px) {
  .chat-header-bar {
    flex-wrap: wrap;
  }

  .chatgpt-workspace {
    --chat-composer-clearance: 16rem;
    height: calc(100vh - 120px);
    padding-bottom: var(--chat-composer-clearance);
  }

  .chat-thread {
    height: calc(100vh - 120px - var(--chat-composer-clearance));
    min-height: 0;
    max-height: calc(100vh - 120px - var(--chat-composer-clearance));
    padding: 4rem 0 1.5rem;
  }

  .chat-message.user {
    max-width: 100%;
  }

  .chat-alert,
  .composer-shell,
  .scroll-bottom-btn {
    left: 50%;
    width: calc(100vw - 32px);
    max-width: none;
  }

  .message-toc {
    right: 0.375rem;
    width: 1.75rem;
  }

  .info-metrics {
    grid-template-columns: 1fr 1fr;
  }

  .provenance-grid {
    grid-template-columns: 1fr;
  }
}
</style>
