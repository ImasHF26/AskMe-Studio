<template>
  <div class="ai-monitoring-view">
    <div class="view-header">
      <div>
        <h2>AI Monitoring & Observability</h2>
        <p class="text-subtitle">Performances, latences, consommation LLM, coûts et fiabilité Text-to-SQL.</p>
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

    <v-alert v-if="loadError" type="error" variant="tonal" density="compact" class="mt-4">
      {{ loadError }}
    </v-alert>
    <v-alert v-if="overview.persistence === 'memory'" type="warning" variant="tonal" density="compact" class="mt-4">
      L'API est en mode mémoire : les traces sont temporaires et seront perdues au redémarrage du service.
    </v-alert>

    <!-- Bandeau KPI global -->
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
          <div class="kpi-label">Latence Moy.</div>
          <div class="kpi-value">{{ overview.averageResponseTimeMs }} ms</div>
          <div class="kpi-sub">P95 : {{ performance.p95LatencyMs }} ms · P99 : {{ performance.p99LatencyMs }} ms</div>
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
          <div class="kpi-value text-amber">${{ cost.totalCostUsd }}</div>
          <div class="kpi-sub">${{ cost.costPerRequest }} / requête</div>
        </v-card>
      </v-col>
    </v-row>

    <!-- Onglets thématiques -->
    <v-tabs v-model="activeTab" color="primary" density="compact" class="mt-4">
      <v-tab value="performance" prepend-icon="mdi-speedometer">
        <v-tooltip activator="parent" location="top">
          Latence moyenne, percentiles P50/P95/P99 et temps d'exécution par modèle
        </v-tooltip>
        Performance & Latence
      </v-tab>
      <v-tab value="costs" prepend-icon="mdi-cash-multiple">
        <v-tooltip activator="parent" location="top">
          Tokens consommés, coût par requête, utilisateur, modèle et session
        </v-tooltip>
        Consommation & Coûts
      </v-tab>
      <v-tab value="reliability" prepend-icon="mdi-shield-check">
        <v-tooltip activator="parent" location="top">
          Fiabilité Text-to-SQL, satisfaction utilisateur et usage LLM
        </v-tooltip>
        Fiabilité & Satisfaction
      </v-tab>
      <v-tab value="history" prepend-icon="mdi-history">
        <v-tooltip activator="parent" location="top">
          Traces détaillées de toutes les interactions IA
        </v-tooltip>
        Historique des Traces
      </v-tab>
    </v-tabs>
    <v-divider class="mb-4" />

    <v-window v-model="activeTab">
      <!-- Onglet Performance -->
      <v-window-item value="performance">
        <v-row>
          <v-col cols="12" md="4">
            <v-card class="section-card" variant="flat">
              <v-card-title class="d-flex align-center justify-space-between">
                <span>Distribution des Latences</span>
                <v-icon icon="mdi-chart-timeline-variant" color="primary" />
              </v-card-title>
              <v-card-text>
                <div class="latency-grid">
                  <div class="metric-box">
                    <div class="metric-label">Latence moyenne</div>
                    <div class="metric-num text-primary">{{ performance.averageLatencyMs }} ms</div>
                  </div>
                  <div class="metric-box">
                    <div class="metric-label">P50 (médiane)</div>
                    <div class="metric-num text-teal">{{ performance.p50LatencyMs }} ms</div>
                  </div>
                  <div class="metric-box">
                    <div class="metric-label">P95</div>
                    <div class="metric-num text-amber">{{ performance.p95LatencyMs }} ms</div>
                  </div>
                  <div class="metric-box">
                    <div class="metric-label">P99</div>
                    <div class="metric-num text-red">{{ performance.p99LatencyMs }} ms</div>
                  </div>
                </div>
                <v-divider class="my-3" />
                <div class="d-flex justify-space-between mb-1"><span class="text-muted">Latence LLM moyenne</span><strong>{{ performance.averageLlmLatencyMs }} ms</strong></div>
                <div class="d-flex justify-space-between"><span class="text-muted">Exécution SQL moyenne</span><strong>{{ performance.averageSqlExecutionTimeMs }} ms</strong></div>
              </v-card-text>
            </v-card>
          </v-col>

          <v-col cols="12" md="8">
            <v-card class="section-card" variant="flat">
              <v-card-title class="d-flex align-center justify-space-between">
                <span>Temps d'Exécution par Modèle</span>
                <v-icon icon="mdi-cpu-64-bit" color="primary" />
              </v-card-title>
              <v-card-text>
                <div v-if="performance.modelPerformance.length === 0" class="text-center py-8 text-muted">
                  Aucune donnée de performance pour cette période.
                </div>
                <v-table v-else density="compact" class="bg-transparent">
                  <thead>
                    <tr>
                      <th>Modèle</th>
                      <th>Fournisseur</th>
                      <th>Requêtes</th>
                      <th>Réponse Moy.</th>
                      <th>Latence LLM</th>
                      <th>Exéc. SQL</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="m in performance.modelPerformance" :key="`${m.provider}-${m.model}`">
                      <td><code>{{ modelShortLabel(m.model) }}</code></td>
                      <td>{{ m.provider }}</td>
                      <td>{{ formatNumber(m.requestCount) }}</td>
                      <td>{{ m.avgResponseMs }} ms</td>
                      <td>{{ m.avgLlmLatencyMs }} ms</td>
                      <td>{{ m.avgSqlExecutionMs }} ms</td>
                    </tr>
                  </tbody>
                </v-table>
              </v-card-text>
            </v-card>
          </v-col>
        </v-row>
      </v-window-item>

      <!-- Onglet Coûts -->
      <v-window-item value="costs">
        <v-row>
          <v-col cols="12" md="4">
            <v-card class="section-card" variant="flat">
              <v-card-title class="d-flex align-center justify-space-between">
                <span>Consommation de Tokens</span>
                <v-icon icon="mdi-counter" color="blue" />
              </v-card-title>
              <v-card-text>
                <div class="latency-grid">
                  <div class="metric-box">
                    <div class="metric-label">Tokens Input</div>
                    <div class="metric-num text-blue">{{ formatNumber(cost.tokenMetrics.totalInputTokens) }}</div>
                  </div>
                  <div class="metric-box">
                    <div class="metric-label">Tokens Output</div>
                    <div class="metric-num text-teal">{{ formatNumber(cost.tokenMetrics.totalOutputTokens) }}</div>
                  </div>
                  <div class="metric-box">
                    <div class="metric-label">Total</div>
                    <div class="metric-num">{{ formatNumber(cost.tokenMetrics.totalTokens) }}</div>
                  </div>
                  <div class="metric-box">
                    <div class="metric-label">Coût / requête</div>
                    <div class="metric-num text-amber">${{ cost.costPerRequest }}</div>
                  </div>
                </div>
                <v-divider class="my-3" />
                <div class="d-flex justify-space-between mb-1">
                  <span class="text-muted">Moy. Input / requête</span><strong>{{ formatNumber(cost.tokenMetrics.avgInputTokensPerRequest) }} tokens</strong>
                </div>
                <div class="d-flex justify-space-between">
                  <span class="text-muted">Moy. Output / requête</span><strong>{{ formatNumber(cost.tokenMetrics.avgOutputTokensPerRequest) }} tokens</strong>
                </div>
              </v-card-text>
            </v-card>
          </v-col>

          <v-col cols="12" md="4">
            <v-card class="section-card h-100" variant="flat">
              <v-card-title class="d-flex align-center justify-space-between">
                <span>Coût par Modèle</span>
                <v-icon icon="mdi-cash" color="amber" />
              </v-card-title>
              <v-card-text>
                <div v-if="cost.costPerModel.length === 0" class="text-center py-8 text-muted">Aucun coût enregistré.</div>
                <div v-else>
                  <div v-for="m in cost.costPerModel" :key="`${m.provider}-${m.model}`" class="mb-3">
                    <div class="d-flex justify-space-between mb-1">
                      <code>{{ modelShortLabel(m.model) }}</code>
                      <span class="text-amber">${{ m.costUsd }} <span class="text-muted">({{ m.requestCount }} req.)</span></span>
                    </div>
                    <v-progress-linear :model-value="calcPercent(m.costUsd, cost.totalCostUsd)" color="amber" height="6" rounded />
                  </div>
                </div>
              </v-card-text>
            </v-card>
          </v-col>

          <v-col cols="12" md="4">
            <v-card class="section-card h-100" variant="flat">
              <v-card-title class="d-flex align-center justify-space-between">
                <span>Coût par Utilisateur</span>
                <v-icon icon="mdi-account-cash" color="primary" />
              </v-card-title>
              <v-card-text>
                <div v-if="cost.costPerUser.length === 0" class="text-center py-8 text-muted">Aucun coût enregistré.</div>
                <div v-else>
                  <div v-for="u in cost.costPerUser" :key="u.userId" class="mb-3">
                    <div class="d-flex justify-space-between mb-1">
                      <span>{{ shortUserLabel(u.userId) }}</span>
                      <span class="text-primary">${{ u.costUsd }} <span class="text-muted">({{ u.requestCount }} req.)</span></span>
                    </div>
                    <v-progress-linear :model-value="calcPercent(u.costUsd, cost.totalCostUsd)" color="primary" height="6" rounded />
                  </div>
                </div>
              </v-card-text>
            </v-card>
          </v-col>
        </v-row>

        <v-row>
          <v-col cols="12">
            <v-card class="section-card" variant="flat">
              <v-card-title class="d-flex align-center justify-space-between">
                <span>Coût par Session</span>
                <v-chip size="small" variant="tonal" color="primary">{{ avgSessionCostLabel() }}</v-chip>
              </v-card-title>
              <v-card-text>
                <div v-if="cost.costPerSession.length === 0" class="text-center py-6 text-muted">
                  Aucune session avec coût enregistré pour cette période.
                </div>
                <v-table v-else density="compact" class="history-table bg-transparent">
                  <thead>
                    <tr>
                      <th>Session</th>
                      <th>Utilisateur</th>
                      <th>Requêtes</th>
                      <th>Tokens</th>
                      <th>Coût</th>
                      <th>Durée</th>
                      <th>Début</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="s in cost.costPerSession" :key="s.sessionId">
                      <td><code>{{ s.sessionId.slice(0, 14) }}...</code></td>
                      <td>{{ shortUserLabel(s.userId) }}</td>
                      <td>{{ s.requestCount }}</td>
                      <td>{{ formatNumber(s.totalTokens) }}</td>
                      <td class="text-amber">${{ s.costUsd }}</td>
                      <td>{{ s.durationMinutes > 0 ? `${s.durationMinutes} min` : '—' }}</td>
                      <td>{{ formatDate(s.sessionStart) }}</td>
                    </tr>
                  </tbody>
                </v-table>
              </v-card-text>
            </v-card>
          </v-col>
        </v-row>
      </v-window-item>

      <!-- Onglet Fiabilité -->
      <v-window-item value="reliability">
        <v-row>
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
                  <strong class="text-primary">
                    {{ feedback.total > 0 ? `${feedback.satisfactionRate}%` : "En attente d'évaluations" }}
                  </strong>
                </div>
                <v-progress-linear
                  v-if="feedback.total > 0"
                  :model-value="feedback.satisfactionRate"
                  color="teal"
                  height="10"
                  rounded
                />
                <div class="d-flex justify-between text-caption text-muted mt-1">
                  <span v-if="feedback.total > 0">
                    {{ feedback.total }} évaluation(s) — {{ feedback.positive }} utile(s), {{ feedback.negative }} non utile(s)
                  </span>
                  <span v-else>Aucune évaluation reçue pour le moment.</span>
                </div>
              </v-card-text>
            </v-card>
          </v-col>
        </v-row>
      </v-window-item>

      <!-- Onglet Historique -->
      <v-window-item value="history">
        <v-card class="section-card" variant="flat">
          <v-card-title class="d-flex align-center justify-space-between">
            <span>Historique des Traces & Interactions IA</span>
            <v-chip size="small" variant="tonal" color="primary">{{ history.length }} traces affichées</v-chip>
          </v-card-title>
          <v-card-text>
            <v-table density="compact" fixed-header class="history-table bg-transparent">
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
      </v-window-item>
    </v-window>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, watch } from 'vue';
import { apiClient } from '../../services/api/client';

const period = ref('7d');
const activeTab = ref('performance');
const overview = ref({
  totalQuestions: 0,
  successRate: 0,
  averageResponseTimeMs: 0,
  p95ResponseTimeMs: 0,
  totalTokens: 0,
  usageNotReportedCount: 0,
  totalErrors: 0,
  estimatedCostUsd: 0,
  persistence: 'memory' as 'memory' | 'postgresql'
});
const performance = ref({
  averageLatencyMs: 0,
  p50LatencyMs: 0,
  p95LatencyMs: 0,
  p99LatencyMs: 0,
  averageLlmLatencyMs: 0,
  averageSqlExecutionTimeMs: 0,
  modelPerformance: [] as Array<{ model: string; provider: string; requestCount: number; avgResponseMs: number; avgLlmLatencyMs: number; avgSqlExecutionMs: number }>
});
const cost = ref({
  totalCostUsd: 0,
  costPerRequest: 0,
  costPerUser: [] as Array<{ userId: string; costUsd: number; inputTokens: number; outputTokens: number; requestCount: number }>,
  costPerModel: [] as Array<{ provider: string; model: string; costUsd: number; inputTokens: number; outputTokens: number; requestCount: number }>,
  costPerSession: [] as Array<{ sessionId: string; userId: string; costUsd: number; totalTokens: number; requestCount: number; sessionStart: string; sessionEnd: string; durationMinutes: number }>,
  tokenMetrics: {
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalTokens: 0,
    avgInputTokensPerRequest: 0,
    avgOutputTokensPerRequest: 0
  }
});
const llmAnalytics = ref<{ providers: Array<any>; models: Array<any> }>({ providers: [], models: [] });
const queryAnalytics = ref({ sqlGenerated: 0, sqlValidated: 0, sqlExecuted: 0, sqlErrors: 0, rejectedQueries: 0, emptyResults: 0 });
const feedback = ref({ positive: 0, negative: 0, total: 0, satisfactionRate: 0 });
const history = ref<Array<any>>([]);
const loadError = ref('');

const loadMonitoringData = async () => {
  try {
    const results = await Promise.allSettled([
      apiClient.get(`/monitoring/overview?period=${period.value}`),
      apiClient.get(`/monitoring/performance?period=${period.value}`),
      apiClient.get(`/monitoring/cost-metrics?period=${period.value}`),
      apiClient.get(`/monitoring/llm-analytics?period=${period.value}`),
      apiClient.get(`/monitoring/query-analytics?period=${period.value}`),
      apiClient.get(`/monitoring/feedback?period=${period.value}`),
      apiClient.get(`/monitoring/history?period=${period.value}&limit=25`)
    ]);

    const labels = ['KPI globaux', 'performances', 'coûts', 'analyses LLM', 'fiabilité SQL', 'feedback', 'historique'];
    const failures: string[] = [];
    const applyResult = <T>(index: number, update: (data: T) => void) => {
      const result = results[index];
      if (result.status === 'fulfilled') {
        update(result.value.data);
      } else {
        failures.push(labels[index]);
      }
    };

    applyResult(0, (data) => (overview.value = data as typeof overview.value));
    applyResult(1, (data) => (performance.value = data as typeof performance.value));
    applyResult(2, (data) => (cost.value = data as typeof cost.value));
    applyResult(3, (data) => (llmAnalytics.value = data as typeof llmAnalytics.value));
    applyResult(4, (data) => (queryAnalytics.value = data as typeof queryAnalytics.value));
    applyResult(5, (data) => (feedback.value = data as typeof feedback.value));
    applyResult(6, (data) => (history.value = data as typeof history.value));
    loadError.value = failures.length ? `Impossible de charger : ${failures.join(', ')}.` : '';
  } catch (err) {
    console.error('Failed to load AI monitoring metrics:', err);
    loadError.value = 'Impossible de charger les données du monitoring. Vérifie que l’API est disponible, puis actualise.';
  }
};

onMounted(() => {
  loadMonitoringData();
});

watch(period, () => {
  loadMonitoringData();
});

const formatNumber = (num: number) => new Intl.NumberFormat().format(num || 0);
const avgSessionCostLabel = () => {
  const sessions = cost.value.costPerSession;
  if (sessions.length === 0) return 'Aucune session';
  const total = sessions.reduce((sum, s) => sum + Number(s.costUsd || 0), 0);
  return `Coût moyen : $${(total / sessions.length).toFixed(4)} / session`;
};
const shortUserLabel = (userId: string) => {
  if (userId === 'system') return 'Système';
  return userId.length > 18 ? `${userId.slice(0, 15)}...` : userId;
};
const modelShortLabel = (model: string) => {
  if (model === 'not-applicable') return 'sans LLM';
  if (model === 'sql-execution') return 'exéc. SQL';
  return model;
};
const overviewTokenLabel = () =>
  overview.value.totalTokens === 0 && overview.value.usageNotReportedCount > 0
    ? 'N/D'
    : formatNumber(overview.value.totalTokens);
const overviewTokenHint = () =>
  overview.value.usageNotReportedCount > 0
    ? `Usage non retourné pour ${overview.value.usageNotReportedCount} appel(s)`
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
const formatDate = (dateStr: string) => (dateStr ? new Date(dateStr).toLocaleString() : '—');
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
  flex-wrap: wrap;
  gap: 12px;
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

.history-table :deep(.v-table__wrapper) {
  max-height: clamp(260px, 55vh, 460px);
  overflow: auto;
  border: 1px solid var(--askme-border, rgba(255, 255, 255, 0.08));
  border-radius: 10px;
}

.history-table :deep(table) {
  min-width: 920px;
}

.history-table :deep(thead th) {
  background: var(--askme-card-bg, #1e293b);
  color: var(--askme-muted, #94a3b8);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  white-space: nowrap;
}

.history-table :deep(tbody td) {
  height: 42px;
  font-size: 13px;
  white-space: nowrap;
}

.history-table :deep(tbody tr:hover td) {
  background: rgba(148, 163, 184, 0.07);
}

.latency-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.metric-box {
  padding: 12px;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 8px;
  text-align: center;
}

.metric-num {
  font-size: 20px;
  font-weight: 700;
}

.metric-label {
  font-size: 11px;
  color: var(--askme-muted, #94a3b8);
  margin-bottom: 4px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
</style>
