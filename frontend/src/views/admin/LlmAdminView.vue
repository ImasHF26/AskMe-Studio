<template>
  <div class="llm-admin-view">
    <div class="view-header">
      <div>
        <h2>Modèles IA</h2>
        <p class="text-subtitle">
          Fournisseurs, clés API (chiffrées, jamais réaffichées) et modèles proposés dans les listes déroulantes.
          Le modèle ★ est utilisé par défaut ; si un fournisseur dépasse son quota, AskMe passe au suivant par priorité.
        </p>
      </div>
      <div class="header-actions">
        <v-btn prepend-icon="mdi-refresh" variant="tonal" size="small" :loading="loading" @click="load">Actualiser</v-btn>
        <v-btn prepend-icon="mdi-plus" color="primary" size="small" @click="openProvider()">Nouveau fournisseur</v-btn>
      </div>
    </div>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = ''">
      {{ error }}
    </v-alert>
    <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = ''">
      {{ notice }}
    </v-alert>

    <!-- Modèles par défaut -->
    <v-card class="panel-card mb-6" variant="flat">
      <v-card-title class="text-subtitle-1">Modèles par défaut</v-card-title>
      <v-card-text class="defaults-grid">
        <v-select
          v-for="purpose in purposes"
          :key="purpose.value"
          :model-value="defaultFor(purpose.value)"
          :items="modelItems(purpose.value)"
          :label="purpose.title"
          density="compact"
          variant="outlined"
          hide-details
          :disabled="busy"
          @update:model-value="(id) => id && setDefault(String(id), purpose.value)"
        />
      </v-card-text>
    </v-card>

    <!-- Fournisseurs -->
    <v-card v-for="provider in providers" :key="provider.id" class="panel-card mb-4" variant="flat">
      <div class="provider-head">
        <div class="provider-title">
          <v-icon :icon="provider.kind === 'ollama' ? 'mdi-llama' : 'mdi-api'" size="20" class="mr-2" />
          <strong>{{ provider.name }}</strong>
          <v-chip size="x-small" variant="tonal" class="ml-2">{{ provider.kind === 'ollama' ? 'Ollama natif' : 'Compatible OpenAI' }}</v-chip>
          <v-chip v-if="provider.coolingDownUntil" size="x-small" color="warning" variant="tonal" class="ml-2" :title="provider.lastError || ''">
            En pause jusqu'à {{ formatTime(provider.coolingDownUntil) }}
          </v-chip>
          <v-chip v-else-if="provider.lastError" size="x-small" color="error" variant="tonal" class="ml-2" :title="provider.lastError">
            Dernière erreur
          </v-chip>
        </div>
        <div class="provider-actions">
          <v-switch
            :model-value="provider.enabled"
            color="primary"
            density="compact"
            hide-details
            inset
            :aria-label="`${provider.name} actif`"
            :disabled="busy"
            @update:model-value="(enabled) => saveProvider(provider.id, { enabled: Boolean(enabled) })"
          />
          <v-btn size="small" variant="tonal" prepend-icon="mdi-lan-connect" :loading="testing === provider.id" @click="testProvider(provider)">
            Tester
          </v-btn>
          <v-btn size="small" variant="tonal" prepend-icon="mdi-sync" :loading="syncing === provider.id" @click="openSync(provider)">
            Synchroniser
          </v-btn>
          <v-btn icon="mdi-pencil-outline" size="small" variant="text" :aria-label="`Modifier ${provider.name}`" @click="openProvider(provider)" />
          <v-btn
            icon="mdi-delete-outline"
            size="small"
            variant="text"
            color="error"
            :aria-label="`Supprimer ${provider.name}`"
            @click="toDelete = { kind: 'provider', id: provider.id, label: provider.name }"
          />
        </div>
      </div>
      <div class="provider-meta">
        {{ provider.baseUrl }} · priorité {{ provider.priority }} · délai {{ provider.timeoutMs / 1000 }} s ·
        {{ provider.hasApiKey ? `clé ${provider.apiKeyHint}` : 'sans clé' }}
      </div>

      <v-table density="compact" class="models-table">
        <thead>
          <tr>
            <th>Modèle</th>
            <th style="width: 300px">Usages</th>
            <th style="width: 170px">Prix $/M tokens (entrée / sortie)</th>
            <th style="width: 80px">Actif</th>
            <th style="width: 60px"></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="model in modelsOf(provider.id)" :key="model.id" :class="{ 'inactive-row': !model.enabled }">
            <td>
              <div class="model-name">{{ model.model }}</div>
              <div class="model-meta">
                <span v-for="purpose in model.defaultFor" :key="purpose" class="mr-2">★ {{ purposeTitle(purpose) }}</span>
                <span v-if="model.dimensions">{{ model.dimensions }} dimensions</span>
              </div>
            </td>
            <td>
              <v-select
                :model-value="model.purposes"
                :items="purposes"
                multiple
                chips
                closable-chips
                density="compact"
                variant="outlined"
                hide-details
                :disabled="busy"
                :aria-label="`Usages de ${model.model}`"
                @update:model-value="(value) => value.length && saveModel(model.id, { purposes: value })"
              />
            </td>
            <td class="price-cell">
              <v-text-field
                :model-value="model.inputPricePerMillion ?? ''"
                type="number"
                min="0"
                step="0.01"
                density="compact"
                variant="outlined"
                hide-details
                placeholder="—"
                :aria-label="`Prix entrée de ${model.model}`"
                @change="(e: Event) => saveModel(model.id, { inputPricePerMillion: toPrice(e) })"
              />
              <v-text-field
                :model-value="model.outputPricePerMillion ?? ''"
                type="number"
                min="0"
                step="0.01"
                density="compact"
                variant="outlined"
                hide-details
                placeholder="—"
                :aria-label="`Prix sortie de ${model.model}`"
                @change="(e: Event) => saveModel(model.id, { outputPricePerMillion: toPrice(e) })"
              />
            </td>
            <td>
              <v-switch
                :model-value="model.enabled"
                color="primary"
                density="compact"
                hide-details
                inset
                :disabled="busy"
                :aria-label="`${model.model} actif`"
                @update:model-value="(enabled) => saveModel(model.id, { enabled: Boolean(enabled) })"
              />
            </td>
            <td class="text-right">
              <v-btn
                icon="mdi-delete-outline"
                size="small"
                variant="text"
                color="error"
                :aria-label="`Supprimer ${model.model}`"
                @click="toDelete = { kind: 'model', id: model.id, label: model.model }"
              />
            </td>
          </tr>
          <tr v-if="!modelsOf(provider.id).length">
            <td colspan="5" class="text-center text-medium-emphasis py-3">Aucun modèle : utilisez « Synchroniser ».</td>
          </tr>
        </tbody>
      </v-table>
    </v-card>

    <!-- Fournisseur : création / modification -->
    <v-dialog v-model="providerOpen" max-width="520">
      <v-card :title="editingId ? `Modifier ${providerDraft.name}` : 'Nouveau fournisseur'">
        <v-card-text>
          <v-text-field v-model="providerDraft.name" label="Nom" />
          <v-select
            v-model="providerDraft.kind"
            :items="[
              { title: 'Compatible OpenAI (Groq, OpenRouter, Mistral…)', value: 'openai' },
              { title: 'Ollama natif (local ou ollama.com)', value: 'ollama' }
            ]"
            label="Protocole"
          />
          <v-text-field
            v-model="providerDraft.baseUrl"
            label="URL de base"
            :hint="providerDraft.kind === 'ollama' ? 'ex. http://ollama:11434 ou https://ollama.com' : 'ex. https://api.groq.com/openai/v1'"
            persistent-hint
          />
          <v-text-field
            v-model="providerDraft.apiKey"
            label="Clé API"
            type="password"
            autocomplete="new-password"
            :hint="editingId ? 'Laisser vide pour conserver la clé actuelle' : 'Facultatif pour Ollama local'"
            persistent-hint
            class="mt-2"
          />
          <v-checkbox v-if="editingId && editingHasKey" v-model="removeKey" label="Supprimer la clé enregistrée" density="compact" hide-details />
          <div class="d-flex ga-3 mt-2">
            <v-text-field v-model.number="providerDraft.priority" type="number" label="Priorité (1 = en premier)" />
            <v-text-field v-model.number="providerDraft.timeoutSeconds" type="number" label="Délai max (s)" />
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="providerOpen = false">Annuler</v-btn>
          <v-btn color="primary" :loading="busy" @click="submitProvider">Enregistrer</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Synchronisation des modèles -->
    <v-dialog v-model="syncOpen" max-width="560">
      <v-card :title="`Modèles disponibles — ${syncProvider?.name || ''}`">
        <v-card-text>
          <v-text-field v-model="syncFilter" label="Filtrer" prepend-inner-icon="mdi-magnify" density="compact" hide-details class="mb-3" />
          <v-select v-model="syncPurposes" :items="purposes" multiple chips label="Usages des modèles ajoutés" density="compact" />
          <div class="sync-list">
            <v-checkbox
              v-for="name in filteredRemote"
              :key="name"
              v-model="syncSelected"
              :value="name"
              :label="name"
              :disabled="isRegistered(name)"
              density="compact"
              hide-details
            />
            <div v-if="!filteredRemote.length" class="text-medium-emphasis py-2">Aucun modèle.</div>
          </div>
          <v-text-field v-model="manualModel" label="Ou saisir un nom de modèle" density="compact" class="mt-3" hide-details />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="syncOpen = false">Fermer</v-btn>
          <v-btn color="primary" :loading="busy" :disabled="!syncSelected.length && !manualModel.trim()" @click="addModels">Ajouter</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Suppression -->
    <v-dialog :model-value="Boolean(toDelete)" max-width="440" @update:model-value="(open) => !open && (toDelete = null)">
      <v-card :title="toDelete?.kind === 'provider' ? 'Supprimer ce fournisseur ?' : 'Supprimer ce modèle ?'">
        <v-card-text>
          <strong>{{ toDelete?.label }}</strong>
          <span v-if="toDelete?.kind === 'provider'"> et tous ses modèles seront retirés. Pour une coupure temporaire, préférez l'interrupteur.</span>
          <span v-else> ne sera plus proposé.</span>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="toDelete = null">Annuler</v-btn>
          <v-btn color="error" :loading="busy" @click="confirmDelete">Supprimer</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { apiClient } from '../../services/api/client';
import { useCopilotStore } from '../../stores/copilot.store';
import type { LlmModelView, LlmProviderView, LlmPurpose } from '../../types';

const copilot = useCopilotStore();
const purposes: Array<{ title: string; value: LlmPurpose }> = [
  { title: 'Text-to-SQL', value: 'sql' },
  { title: 'Narration', value: 'narrative' },
  { title: 'Couche sémantique', value: 'semantic' },
  { title: 'Embeddings', value: 'embedding' }
];

const providers = ref<LlmProviderView[]>([]);
const models = ref<LlmModelView[]>([]);
const loading = ref(false);
const busy = ref(false);
const testing = ref('');
const syncing = ref('');
const error = ref('');
const notice = ref('');

const providerOpen = ref(false);
const editingId = ref('');
const editingHasKey = ref(false);
const removeKey = ref(false);
const providerDraft = reactive({ name: '', kind: 'openai' as 'openai' | 'ollama', baseUrl: '', apiKey: '', priority: 50, timeoutSeconds: 15 });

const syncOpen = ref(false);
const syncProvider = ref<LlmProviderView | null>(null);
const remoteModels = ref<string[]>([]);
const syncSelected = ref<string[]>([]);
const syncPurposes = ref<LlmPurpose[]>(['sql']);
const syncFilter = ref('');
const manualModel = ref('');

const toDelete = ref<{ kind: 'provider' | 'model'; id: string; label: string } | null>(null);

const errorMessage = (err: unknown) => {
  const message = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  return Array.isArray(message) ? message.join(' ') : message || 'Opération impossible.';
};
const purposeTitle = (purpose: LlmPurpose) => purposes.find((item) => item.value === purpose)?.title || purpose;
const formatTime = (value: string) => new Date(value).toLocaleTimeString('fr-FR');
const modelsOf = (providerId: string) => models.value.filter((model) => model.providerId === providerId);
const defaultFor = (purpose: LlmPurpose) => models.value.find((model) => model.defaultFor.includes(purpose))?.id ?? null;
const modelItems = (purpose: LlmPurpose) =>
  models.value
    .filter((model) => model.purposes.includes(purpose))
    .map((model) => ({
      title: `${providers.value.find((provider) => provider.id === model.providerId)?.name || model.providerId} — ${model.model}`,
      value: model.id
    }));
const isRegistered = (name: string) => models.value.some((model) => model.providerId === syncProvider.value?.id && model.model === name);
const filteredRemote = computed(() =>
  remoteModels.value.filter((name) => name.toLowerCase().includes(syncFilter.value.trim().toLowerCase())).slice(0, 200)
);
const toPrice = (event: Event) => {
  const raw = (event.target as HTMLInputElement).value;
  return raw === '' ? null : Number(raw);
};

/** Recharge la page et la liste déroulante du chat. */
async function load() {
  loading.value = true;
  error.value = '';
  try {
    const [providerResponse, modelResponse] = await Promise.all([
      apiClient.get<LlmProviderView[]>('/llm/admin/providers'),
      apiClient.get<LlmModelView[]>('/llm/admin/models')
    ]);
    providers.value = providerResponse.data;
    models.value = modelResponse.data;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

async function run(action: () => Promise<unknown>, success?: string) {
  busy.value = true;
  error.value = '';
  try {
    await action();
    if (success) notice.value = success;
    await Promise.all([load(), copilot.loadProviderModelConfig(true)]);
  } catch (err) {
    error.value = errorMessage(err);
    await load();
  } finally {
    busy.value = false;
  }
}

function openProvider(provider?: LlmProviderView) {
  editingId.value = provider?.id || '';
  editingHasKey.value = Boolean(provider?.hasApiKey);
  removeKey.value = false;
  Object.assign(providerDraft, {
    name: provider?.name || '',
    kind: provider?.kind || 'openai',
    baseUrl: provider?.baseUrl || '',
    apiKey: '',
    priority: provider?.priority ?? 50,
    timeoutSeconds: (provider?.timeoutMs ?? 15000) / 1000
  });
  providerOpen.value = true;
}

async function submitProvider() {
  const payload: Record<string, unknown> = {
    name: providerDraft.name,
    kind: providerDraft.kind,
    baseUrl: providerDraft.baseUrl,
    priority: Number(providerDraft.priority),
    timeoutMs: Math.round(Number(providerDraft.timeoutSeconds) * 1000)
  };
  // Clé : envoyée seulement si saisie ; chaîne vide = suppression explicite
  if (providerDraft.apiKey) payload.apiKey = providerDraft.apiKey;
  else if (removeKey.value) payload.apiKey = '';
  await run(
    () => (editingId.value ? apiClient.patch(`/llm/admin/providers/${editingId.value}`, payload) : apiClient.post('/llm/admin/providers', payload)),
    `Fournisseur ${providerDraft.name} enregistré.`
  );
  if (!error.value) providerOpen.value = false;
}

const saveProvider = (id: string, patch: Partial<LlmProviderView>) => run(() => apiClient.patch(`/llm/admin/providers/${id}`, patch));
const saveModel = (id: string, patch: Partial<LlmModelView>) =>
  run(() => apiClient.patch(`/llm/admin/models/${encodeURIComponent(id)}`, patch));
const setDefault = (id: string, purpose: LlmPurpose) =>
  run(() => apiClient.post(`/llm/admin/models/${encodeURIComponent(id)}/default`, { purpose }), `Modèle par défaut « ${purposeTitle(purpose)} » mis à jour.`);

async function testProvider(provider: LlmProviderView) {
  testing.value = provider.id;
  try {
    const result = (await apiClient.post<{ ok: boolean; message: string; latencyMs: number }>(`/llm/admin/providers/${provider.id}/test`)).data;
    if (result.ok) notice.value = `${provider.name} : ${result.message} (${result.latencyMs} ms)`;
    else error.value = `${provider.name} : ${result.message}`;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    testing.value = '';
  }
}

async function openSync(provider: LlmProviderView) {
  syncing.value = provider.id;
  syncProvider.value = provider;
  syncSelected.value = [];
  syncFilter.value = '';
  manualModel.value = '';
  syncPurposes.value = provider.kind === 'ollama' ? ['sql'] : ['sql', 'narrative', 'semantic'];
  remoteModels.value = [];
  try {
    remoteModels.value = (await apiClient.get<string[]>(`/llm/admin/providers/${provider.id}/remote-models`)).data;
  } catch (err) {
    // La saisie manuelle reste possible si le fournisseur ne liste pas ses modèles
    error.value = errorMessage(err);
  } finally {
    syncing.value = '';
    syncOpen.value = true;
  }
}

async function addModels() {
  const provider = syncProvider.value;
  if (!provider) return;
  const names = Array.from(new Set([...syncSelected.value, manualModel.value.trim()].filter(Boolean)));
  await run(async () => {
    for (const name of names) {
      await apiClient.post('/llm/admin/models', { providerId: provider.id, model: name, purposes: syncPurposes.value });
    }
  }, `${names.length} modèle(s) ajouté(s) à ${provider.name}.`);
  if (!error.value) syncOpen.value = false;
}

async function confirmDelete() {
  const target = toDelete.value;
  if (!target) return;
  await run(
    () =>
      target.kind === 'provider'
        ? apiClient.delete(`/llm/admin/providers/${target.id}`)
        : apiClient.delete(`/llm/admin/models/${encodeURIComponent(target.id)}`),
    `${target.label} supprimé.`
  );
  toDelete.value = null;
}

onMounted(load);
</script>

<style scoped>
.llm-admin-view {
  max-width: 1200px;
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

.header-actions,
.provider-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.text-subtitle {
  max-width: 720px;
  opacity: 0.75;
}

.panel-card {
  background: var(--askme-card-bg, #1e293b);
  border: 1px solid var(--askme-border, rgba(255, 255, 255, 0.08));
  border-radius: 12px;
  overflow: hidden;
}

.defaults-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}

.provider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 14px 16px 4px;
}

.provider-title {
  display: flex;
  align-items: center;
}

.provider-meta {
  padding: 0 16px 10px;
  font-size: 12px;
  opacity: 0.7;
  word-break: break-all;
}

.model-name {
  font-weight: 600;
  font-family: ui-monospace, monospace;
  font-size: 13px;
}

.model-meta {
  font-size: 11px;
  opacity: 0.7;
}

.price-cell {
  display: flex;
  gap: 6px;
  align-items: center;
  padding-top: 6px !important;
  padding-bottom: 6px !important;
}

.inactive-row {
  opacity: 0.55;
}

.sync-list {
  max-height: 320px;
  overflow-y: auto;
}
</style>
