<template>
  <div class="ai-monitoring-view">
    <div class="view-header">
      <div>
        <h2>AI Monitoring & Observability</h2>
        <p class="text-subtitle">Suivi des performances, de la consommation LLM, de la fiabilité Text-to-SQL et des retours utilisateurs.</p>
      </div>
      <div class="header-actions">
        <v-btn-toggle v-model="period" mandatory density="compact" color="primary" variant="outlined">
          <v-btn value="24h">24h</v-btn>
          <v-btn value="7d">7 jours</v-btn>
          <v-btn value="30d">30 jours</v-btn>
          <v-btn value="all">Tout</v-btn>
        </v-btn-toggle>
        <v-btn prepend-icon="mdi-refresh" variant="tonal" size="small" @click="loadMonitoringData">
          Actualiser
        </v-btn>
      </div>
    </div>

    <v-row class="mt-2">
      <v-col cols="12" sm="6" md="2">
        <v-card class="kpi-card" variant="flat">
          <div class="kpi-label">Total Questions</div>
          <div class="kpi-value text-primary">{{ overview.totalQuestions }}</div>
          <div class="kpi-sub">Interactions Copilot</div>
        </v-card>
      </v-col>
      <v-col cols="12" sm="6" md="2">
        <v-card class="kpi-card" variant="flat">
          <div class="kpi-label">Taux de Succès</div>
          <div class="kpi-value text-teal">{{ overview.successRate }}%</div>
          <div class="kpi-sub">Requêtes exécutées</div>
        </v-card>
      </v-col>
      <v-col cols="12" sm="6" md="2">
        <v-card class="kpi-card" variant="flat">
          <div class="kpi-label">Temps Moyen</div>
          <div class="kpi-value">{{ overview.averageResponseTimeMs }} ms</div>
          <div class="kpi-sub">P95: {{ overview.p95ResponseTimeMs }} ms</div>
        </v-card>
      </v-col>
      <v-col cols="12" sm="6" md="2">
        <v-card class="kpi-card" variant="flat">
          <div class="kpi-label">Total Tokens</div>
          <div class="kpi-value text-blue">{{ overviewTokenLabel() }}</div>
          <div class="kpi-sub">{{ overviewTokenHint() }}</div>
        </v-card>
      </v-col>
      <v-col cols="12" sm="6" md="2">
        <v-card class="kpi-card" variant="flat">
          <div class="kpi-label">Total Erreurs</div>
          <div class="kpi-value text-red">{{ overview.totalErrors }}</div>
          <div class="kpi-sub">LLM, SQL & Service</div>
        </v-card>
      </v-col>
      <v-col cols="12" sm="6" md="2">
        <v-card class="kpi-card" variant="flat">
          <div class="kpi-label">Coût Estimé</div>
          <div class="kpi-value text-amber">${{ overview.estimatedCostUsd }}</div>
          <div class="kpi-sub">Groq / OpenRouter</div>
        </v-card>
      </v-col>
    </v-row>

    <v-row class="mt-4">
      <!-- LLM Analytics -->
      <v-col cols="12" md="6">
        <v-card class="section-card" variant="flat">
          <v-card-title class="d-flex align-center justify-space-between">
            <span>Utilisation des Fournisseurs & Modèles LLM</span>
            <v-icon icon="mdi-cpu-64-bit" color="primary" />
          </v-card-title>
          <v-card-text>
            <div v-if="llmAnalytics.providers.length === 0" class="text-center py-8 text-muted">
              Aucune donnée LLM enregistrée pour cette période.
            </div>
            <div v-else>
              <div v-for="prov in llmAnalytics.providers" :key="prov.provider" class="mb-4">
                <div class="d-flex justify-between mb-1">
                  <strong>{{ prov.provider.toUpperCase() }}</strong>
                  <span class="text-muted">{{ prov.requests }} requêtes — {{ providerTokenLabel(prov) }} — ${{ prov.costUsd }}</span>
                </div>
                <v-progress-linear :model-value="calcPercent(prov.requests, overview.totalQuestions)" color="primary" height="8" rounded />
              </div>

              <v-divider class="my-4" />

              <div class="text-subtitle-2 mb-2">Répartition par Modèle</div>
              <v-table density="compact" class="bg-transparent">
                <thead>
                  <tr>
                    <th>Modèle</th>
                    <th>Fournisseur</th>
                    <th>Requêtes</th>
                    <th>Tokens</th>
                    <th>Latence Moy.</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="mod in llmAnalytics.models" :key="mod.model">
                    <td><code>{{ mod.model }}</code></td>
                    <td>{{ mod.provider }}</td>
                    <td>{{ mod.requests }}</td>
                    <td>{{ tokenUsageLabel(mod) }}</td>
                    <td>{{ mod.avgLatencyMs }} ms</td>
                  </tr>
                </tbody>
              </v-table>
            </div>
          </v-card-text>
        </v-card>
      </v-col>

      <!-- Query Reliability & Feedback -->
      <v-col cols="12" md="6">
        <v-card class="section-card" variant="flat">
          <v-card-title class="d-flex align-center justify-space-between">
            <span>Fiabilité Text-to-SQL & Satisfaction</span>
            <v-icon icon="mdi-shield-check" color="teal" />
          </v-card-title>
          <v-card-text>
            <v-row class="text-center mb-4">
              <v-col cols="4">
                <div class="metric-box">
                  <div class="metric-num text-teal">{{ queryAnalytics.sqlValidated }}</div>
                  <div class="metric-label">SQL Validés</div>
                </div>
              </v-col>
              <v-col cols="4">
                <div class="metric-box">
                  <div class="metric-num text-red">{{ queryAnalytics.sqlErrors }}</div>
                  <div class="metric-label">Erreurs SQL</div>
                </div>
              </v-col>
              <v-col cols="4">
                <div class="metric-box">
                  <div class="metric-num text-amber">{{ queryAnalytics.rejectedQueries }}</div>
                  <div class="metric-label">Rejetés Sécurité</div>
                </div>
              </v-col>
            </v-row>

            <v-divider class="my-3" />

            <div class="d-flex align-center justify-space-between mb-2">
              <span>Taux de Satisfaction Utilisateur (Feedback)</span>
              <strong class="text-primary">{{ feedback.satisfactionRate }}%</strong>
            </div>
            <v-progress-linear :model-value="feedback.satisfactionRate" color="teal" height="10" rounded />
            <div class="d-flex justify-between text-caption text-muted mt-1">
              <span>Pouces positifs : {{ feedback.positive }}</span>
              <span>Pouces négatifs : {{ feedback.negative }}</span>
            </div>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <!-- History & Traces table -->
    <v-row class="mt-4">
      <v-col cols="12">
        <v-card class="section-card" variant="flat">
          <v-card-title class="d-flex align-center justify-space-between">
            <span>Historique des Traces & Interactions IA</span>
            <v-chip size="small" variant="tonal" color="primary">Temps Réel</v-chip>
          </v-card-title>
          <v-card-text>
            <v-table density="comfortable" class="bg-transparent">
              <thead>
                <tr>
                  <th>Trace ID</th>
                  <th>Type</th>
                  <th>Fournisseur / Modèle</th>
                  <th>Statut</th>
                  <th>Durée</th>
                  <th>Tokens</th>
                  <th>Coût</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="history.length === 0">
                  <td colspan="8" class="text-center py-6 text-muted">Aucune trace de monitoring enregistrée.</td>
                </tr>
                <tr v-for="item in history" :key="item.id">
                  <td><code>{{ item.traceId.slice(0, 10) }}...</code></td>
                  <td><v-chip size="x-small" variant="tonal">{{ item.eventType }}</v-chip></td>
                  <td>{{ providerLabel(item) }} / <code>{{ modelLabel(item) }}</code></td>
                  <td>
                    <v-chip size="x-small" :color="statusColor(item.status)" variant="tonal">
                      {{ item.status }}
                    </v-chip>
                  </td>
                  <td>{{ item.responseTimeMs }} ms</td>
                  <td>{{ tokenUsageLabel(item) }}</td>
                  <td>${{ item.estimatedCostUsd ?? 0 }}</td>
                  <td>{{ formatDate(item.createdAt) }}</td>
                </tr>
              </tbody>
            </v-table>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, watch } from 'vue';
import { apiClient } from '../../services/api/client';

const period = ref('7d');
const overview = ref({
  totalQuestions: 0,
  successRate: 0,
  averageResponseTimeMs: 0,
  p95ResponseTimeMs: 0,
  totalTokens: 0,
  usageNotReportedCount: 0,
  totalErrors: 0,
  estimatedCostUsd: 0
});
const llmAnalytics = ref<{ providers: Array<any>; models: Array<any> }>({ providers: [], models: [] });
const queryAnalytics = ref({ sqlGenerated: 0, sqlValidated: 0, sqlExecuted: 0, sqlErrors: 0, rejectedQueries: 0, emptyResults: 0 });
const feedback = ref({ positive: 0, negative: 0, satisfactionRate: 0 });
const history = ref<Array<any>>([]);

const loadMonitoringData = async () => {
  try {
    const [ovRes, llmRes, qRes, fRes, hRes] = await Promise.all([
      apiClient.get(`/monitoring/overview?period=${period.value}`),
      apiClient.get(`/monitoring/llm-analytics?period=${period.value}`),
      apiClient.get(`/monitoring/query-analytics?period=${period.value}`),
      apiClient.get(`/monitoring/feedback?period=${period.value}`),
      apiClient.get(`/monitoring/history?period=${period.value}&limit=25`)
    ]);
    overview.value = ovRes.data;
    llmAnalytics.value = llmRes.data;
    queryAnalytics.value = qRes.data;
    feedback.value = fRes.data;
    history.value = hRes.data;
  } catch (err) {
    console.error('Failed to load AI monitoring metrics:', err);
  }
};

onMounted(() => {
  loadMonitoringData();
});

watch(period, () => {
  loadMonitoringData();
});

const formatNumber = (num: number) => new Intl.NumberFormat().format(num || 0);
const overviewTokenLabel = () =>
  overview.value.totalTokens === 0 && overview.value.usageNotReportedCount > 0
    ? 'N/D'
    : formatNumber(overview.value.totalTokens);
const overviewTokenHint = () =>
  overview.value.usageNotReportedCount > 0
    ? `Usage non retournée pour ${overview.value.usageNotReportedCount} appel(s)`
    : 'Entrants & Sortants';
const calcPercent = (val: number, total: number) => (total > 0 ? Math.round((val / total) * 100) : 0);
const statusColor = (status: string) => {
  if (status === 'success') return 'teal';
  if (status === 'error' || status === 'execution_error') return 'red';
  if (status === 'validation_error' || status === 'rejected') return 'amber';
  return 'blue';
};
const providerLabel = (item: { provider: string }) => {
  if (item.provider === 'semantic') return 'Moteur sémantique';
  if (item.provider === 'internal') return 'Interne';
  if (item.provider === 'unknown') return 'Non attribué';
  return item.provider;
};
const modelLabel = (item: { provider: string; model: string }) => {
  if (item.model === 'business-intent') return 'Plan déterministe';
  if (item.model === 'semantic-fallback') return 'Repli sémantique';
  if (item.model === 'not-applicable') return 'Sans appel LLM';
  if (item.model === 'sql-execution') return 'Exécution SQL';
  if (item.model === 'unknown') return item.provider === 'unknown' ? 'Non enregistré' : 'Modèle non enregistré';
  return item.model;
};
const tokenUsageLabel = (item: {
  eventType?: string;
  provider?: string;
  totalTokens?: number;
  tokens?: number;
  usageNotReportedRequests?: number;
  metadata?: { usageReported?: boolean };
}) => {
  if (item.eventType === 'sql_execution' || item.provider === 'internal' || item.provider === 'semantic') return '—';
  const tokens = Number(item.totalTokens ?? item.tokens ?? 0);
  if (tokens > 0 || item.metadata?.usageReported === true) return formatNumber(tokens);
  if (item.metadata?.usageReported === false || (item.usageNotReportedRequests || 0) > 0) return 'Non retourné';
  if (
    tokens === 0 &&
    item.eventType === 'text_to_sql' &&
    ['groq', 'openrouter', 'ollama'].includes(item.provider || '')
  ) {
    return 'Non enregistré';
  }
  if (item.provider === 'unknown') return 'Non enregistré';
  return formatNumber(tokens);
};
const providerTokenLabel = (provider: { tokens: number; usageNotReportedRequests?: number }) =>
  provider.tokens > 0
    ? `${formatNumber(provider.tokens)} tokens`
    : provider.usageNotReportedRequests
      ? 'consommation non retournée'
      : '0 tokens';
const formatDate = (dateStr: string) => new Date(dateStr).toLocaleString();
</script>

<style scoped>
.ai-monitoring-view {
  max-width: 1400px;
  margin: 0 auto;
}

.view-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24px;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.kpi-card {
  padding: 18px;
  background: var(--askme-card-bg, #1e293b);
  border: 1px solid var(--askme-border, rgba(255, 255, 255, 0.08));
  border-radius: 12px;
}

.kpi-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--askme-muted, #94a3b8);
  text-transform: uppercase;
}

.kpi-value {
  font-size: 24px;
  font-weight: 700;
  margin: 6px 0 2px;
  color: var(--askme-ink, #f8fafc);
}

.kpi-sub {
  font-size: 11px;
  color: var(--askme-muted, #94a3b8);
}

.section-card {
  background: var(--askme-card-bg, #1e293b);
  border: 1px solid var(--askme-border, rgba(255, 255, 255, 0.08));
  border-radius: 12px;
}

.metric-box {
  padding: 12px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 8px;
}

.metric-num {
  font-size: 20px;
  font-weight: 700;
}

.metric-label {
  font-size: 11px;
  color: var(--askme-muted, #94a3b8);
  margin-top: 4px;
}
</style>
