<template>
  <v-card class="pa-4 datasource-manager" rounded="lg">
    <div class="d-flex align-center justify-space-between mb-3">
      <h3 class="text-h6">Data Sources</h3>
      <div class="d-flex align-center ga-2">
        <v-btn
          icon="mdi-database-import-outline"
          size="small"
          variant="tonal"
          :disabled="!canManage"
          aria-label="Remplir avec le datawarehouse de test"
          title="Remplir avec le datawarehouse de test"
          @click="fillTestWarehouse"
        />
        <v-btn size="small" variant="tonal" prepend-icon="mdi-refresh" @click="store.fetchAll" :loading="store.loading">
          Refresh
        </v-btn>
      </div>
    </div>

    <v-row class="mb-2">
      <v-col cols="12" md="6">
        <v-text-field
          v-model="name"
          :label="type === 'file' ? 'Nom de la source (par défaut : nom du fichier)' : 'Connection name'"
          variant="outlined"
          density="comfortable"
          hide-details
        />
      </v-col>
      <v-col cols="12" md="2">
        <v-select
          v-model="type"
          :items="types"
          :disabled="Boolean(editingId)"
          label="Type"
          variant="outlined"
          density="comfortable"
          hide-details
        />
      </v-col>
      <v-col v-if="type !== 'file'" cols="12" md="2">
        <v-text-field
          v-model="port"
          label="Port"
          type="number"
          variant="outlined"
          density="comfortable"
          hide-details
          :placeholder="String(currentEngine?.defaultPort ?? '')"
        />
      </v-col>
      <v-col v-if="type !== 'file'" cols="12" md="2">
        <v-text-field
          v-model="host"
          label="Host / URL"
          variant="outlined"
          density="comfortable"
          hide-details
          placeholder="localhost"
        />
      </v-col>
    </v-row>

    <v-row v-if="type === 'file'" class="mb-3">
      <v-col cols="12" md="6">
        <v-file-input
          :model-value="file"
          accept=".csv,.xlsx"
          :label="editingId ? 'Nouvelle version du fichier (facultatif)' : 'Fichier CSV ou XLSX'"
          prepend-icon="mdi-file-delimited-outline"
          variant="outlined"
          density="comfortable"
          hide-details
          show-size
          @update:model-value="onFileSelected"
        />
      </v-col>
      <v-col cols="12" md="3">
        <v-select
          v-model="delimiter"
          :items="delimiterItems"
          label="Séparateur (CSV)"
          variant="outlined"
          density="comfortable"
          hide-details
        />
      </v-col>
      <v-col cols="12" md="3" class="d-flex align-center">
        <v-checkbox v-model="hasHeader" label="Première ligne = en-têtes" density="comfortable" hide-details />
      </v-col>
      <v-col v-if="store.creating && uploadProgress < 100" cols="12">
        <v-progress-linear :model-value="uploadProgress" color="teal" height="6" rounded />
      </v-col>
    </v-row>

    <v-row v-else class="mb-3">
      <v-col cols="12" md="3">
        <v-text-field v-model="database" label="Database" variant="outlined" density="comfortable" hide-details />
      </v-col>
      <v-col cols="12" md="3">
        <v-text-field v-model="username" label="Username" variant="outlined" density="comfortable" hide-details />
      </v-col>
      <v-col cols="12" md="3">
        <v-text-field
          v-model="password"
          label="Password"
          type="password"
          variant="outlined"
          density="comfortable"
          hide-details
        />
      </v-col>
      <v-col cols="12" md="3" class="d-flex">
        <v-btn
          block
          variant="tonal"
          prepend-icon="mdi-database-search-outline"
          :loading="loadingSchemas"
          :disabled="!canLoadSchemas"
          @click="loadSchemas"
        >
          Charger les schemas
        </v-btn>
      </v-col>
      <v-col cols="12" md="6">
        <v-checkbox v-model="ssl" label="Connexion chiffrée (SSL/TLS)" density="comfortable" hide-details />
      </v-col>
      <v-col v-if="ssl" cols="12" md="6">
        <v-checkbox
          v-model="sslSkipVerify"
          label="Accepter un certificat non vérifié (auto-signé)"
          density="comfortable"
          hide-details
        />
      </v-col>
    </v-row>

    <v-row class="mb-3">
      <v-col cols="12" md="8">
        <v-alert v-if="type === 'file'" type="info" variant="tonal" density="compact">
          Le fichier est copié dans une base dédiée (une table par feuille) ; la source s'interroge ensuite comme une base PostgreSQL. Limites : 50 Mo, 1 000 000 de lignes, 200 colonnes, 20 feuilles. Les fichiers .xls sont à enregistrer en .xlsx.
        </v-alert>
        <v-combobox
          v-else
          v-model="schema"
          :items="availableSchemas"
          :label="type === 'postgresql' ? 'Schema PostgreSQL' : 'Schéma (dbo par défaut)'"
          placeholder="Choisir ou saisir un schema"
          variant="outlined"
          density="comfortable"
          hide-details
          :disabled="!hasSchemaField"
          :error="type === 'postgresql' && !schema.trim()"
        />
      </v-col>
      <v-col cols="12" md="4" class="d-flex ga-2">
        <v-btn
          v-if="editingId"
          variant="tonal"
          prepend-icon="mdi-close"
          @click="cancelEdit"
        >
          Annuler
        </v-btn>
        <v-btn
          block
          :color="editingId ? 'primary' : 'teal'"
          :loading="store.creating"
          :disabled="!canCreate"
          :prepend-icon="editingId ? 'mdi-check' : 'mdi-plus'"
          @click="saveDatasource"
        >
          {{ editingId ? 'Enregistrer' : 'Add' }}
        </v-btn>
      </v-col>
    </v-row>

    <v-alert v-if="schemaError" type="warning" variant="tonal" density="compact" class="mb-3">
      {{ schemaError }}
    </v-alert>

    <v-alert
      v-if="currentEngine?.mode === 'profiling'"
      type="warning"
      variant="tonal"
      density="compact"
      class="mb-3"
    >
      <v-icon icon="mdi-information-outline" size="small" class="mr-1" />
      Mode <strong>Profilage uniquement</strong> : l'exploration et la modélisation sémantique sont supportées. L'exécution des requêtes conversationnelles Text-to-SQL est réservée aux bases SQL (PostgreSQL, MySQL, MariaDB, SQL Server) et aux fichiers importés.
    </v-alert>

    <div v-if="type !== 'file'" class="d-flex align-center ga-2 mb-3">
      <v-btn
        size="small"
        variant="outlined"
        prepend-icon="mdi-connection"
        :loading="store.testing"
        :disabled="!canManage"
        @click="testConnection"
      >
        Test Connection
      </v-btn>
      <v-chip v-if="testMessage" :color="testOk ? 'green' : 'red'" size="small" variant="tonal">
        {{ testMessage }}
      </v-chip>
    </div>

    <v-alert v-if="!canManage" type="info" variant="tonal" class="mb-3">
      Viewer role has read-only access.
    </v-alert>

    <v-alert v-if="store.error" type="error" variant="tonal" class="mb-3">{{ store.error }}</v-alert>

    <v-alert v-if="importReport" type="success" variant="tonal" class="mb-3" closable @click:close="importReport = null">
      <div class="mb-2">
        <strong>{{ importReport.fileName }}</strong> importé
        <span v-if="importReport.encoding"> • encodage {{ importReport.encoding }}</span>
        <span v-if="importReport.delimiter"> • séparateur « {{ importReport.delimiter === '\t' ? 'tabulation' : importReport.delimiter }} »</span>
      </div>
      <div v-for="table in importReport.tables" :key="table.name" class="mb-2">
        <div>
          Table <code>{{ table.name }}</code>
          <span v-if="table.sourceName !== table.name"> (« {{ table.sourceName }} »)</span>
          : {{ table.rowCount.toLocaleString() }} ligne(s)
        </div>
        <v-table density="compact" class="import-report-table">
          <thead>
            <tr>
              <th>Colonne d'origine</th>
              <th>Nom SQL</th>
              <th>Type</th>
              <th>Exemple</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="column in table.columns" :key="column.name">
              <td>{{ column.originalName }}</td>
              <td><code>{{ column.name }}</code></td>
              <td>{{ column.type }}</td>
              <td>{{ column.example ?? '—' }}</td>
            </tr>
          </tbody>
        </v-table>
      </div>
      <ul v-if="importReport.warnings.length" class="ml-4">
        <li v-for="warning in importReport.warnings" :key="warning">{{ warning }}</li>
      </ul>
    </v-alert>

    <v-list lines="two" border rounded="lg">
      <v-list-item
        v-for="item in store.items"
        :key="item.id"
        :title="item.name"
        :subtitle="`${item.type.toUpperCase()} • ${item.schema ? 'Schéma: ' + item.schema + ' • ' : ''}${formatDate(item.createdAt)}`"
        :active="store.selectedId === item.id"
        @click="selectDatasource(item.id)"
      >
        <template #append>
          <div class="d-flex align-center ga-2">
            <v-chip
              size="x-small"
              :color="isQueryableDatasource(item.type) ? 'teal' : 'amber'"
              variant="tonal"
              class="font-weight-medium"
            >
              {{ isQueryableDatasource(item.type) ? 'Requêtage interactif' : 'Profilage seul' }}
            </v-chip>
            <v-btn
              v-if="canManage"
              icon="mdi-pencil-outline"
              size="x-small"
              variant="text"
              color="primary"
              title="Modifier cette source"
              @click.stop="startEdit(item)"
            />
            <v-btn
              v-if="canManage"
              icon="mdi-delete-outline"
              size="x-small"
              variant="text"
              color="error"
              title="Supprimer cette source"
              @click.stop="promptDelete(item)"
            />
          </div>
        </template>
      </v-list-item>
    </v-list>

    <!-- Modal de confirmation de suppression en cascade -->
    <v-dialog v-model="deleteConfirmOpen" max-width="480">
      <v-card class="pa-4">
        <v-card-title class="d-flex align-center ga-2 text-h6 text-error">
          <v-icon icon="mdi-alert-octagon-outline" color="error" />
          Supprimer la source de données ?
        </v-card-title>
        <v-card-text>
          <p class="mb-2">
            Êtes-vous sûr de vouloir supprimer la source <strong>{{ sourceToDelete?.name }}</strong> ?
          </p>
          <v-alert type="warning" variant="tonal" density="compact" class="text-caption">
            <strong>Impact en cascade :</strong> cette action supprimera définitivement la source, sa couche sémantique associée, ses métriques (KPIs), synonymes et index vectoriels<span v-if="sourceToDelete && isImportedDatasource(sourceToDelete.type)">, ainsi que les données importées du fichier</span>.
          </v-alert>
        </v-card-text>
        <v-card-actions class="justify-end">
          <v-btn variant="tonal" @click="deleteConfirmOpen = false">Annuler</v-btn>
          <v-btn color="error" variant="flat" :loading="deleting" @click="confirmDelete">
            Supprimer définitivement
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-card>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useAuthStore } from '../../stores/auth.store';
import { useDatasourceStore } from '../../stores/datasource.store';
import {
  isImportedDatasource,
  isQueryableDatasource,
  type DatasourceType,
  type EngineDescriptor,
  type FileImportReport
} from '../../types';

/** Choix du formulaire : identifiant du catalogue (moteur), ou `file` pour déposer un CSV / XLSX. */
type FormType = string;

const store = useDatasourceStore();
const auth = useAuthStore();
const emit = defineEmits<{
  created: [id: string];
  tested: [ok: boolean];
  selected: [id: string];
}>();

const name = ref('');
const type = ref<FormType>('postgresql');
const file = ref<File | null>(null);
const delimiter = ref('auto');
const hasHeader = ref(true);
const uploadProgress = ref(0);
const importReport = ref<FileImportReport | null>(null);
const delimiterItems = [
  { title: 'Détection automatique', value: 'auto' },
  { title: 'Virgule ,', value: ',' },
  { title: 'Point-virgule ;', value: ';' },
  { title: 'Tabulation', value: 'tab' },
  { title: 'Barre verticale |', value: '|' }
];
const host = ref('');
const port = ref('');
const database = ref('');
const schema = ref('');
const username = ref('');
const password = ref('');
const ssl = ref(false);
const sslSkipVerify = ref(false);
const testMessage = ref('');
const testOk = ref(false);
const availableSchemas = ref<string[]>([]);
const loadingSchemas = ref(false);
const schemaError = ref('');
const editingId = ref<string | null>(null);
const deleteConfirmOpen = ref(false);
const sourceToDelete = ref<any>(null);
const deleting = ref(false);
// Repli si le catalogue du serveur est indisponible.
const fallbackEngines: EngineDescriptor[] = [
  { id: 'postgresql', label: 'PostgreSQL', family: 'relational', mode: 'direct', queryable: true, defaultPort: 5432, fields: [] },
  { id: 'file', label: 'Fichier CSV / XLSX', family: 'file', mode: 'import', queryable: true, fields: [] }
];
const engines = computed(() => (store.engines.length ? store.engines : fallbackEngines));
const types = computed(() => engines.value.map((engine) => ({ title: engine.label, value: engine.id })));
const currentEngine = computed(() => engines.value.find((engine) => engine.id === type.value));
const hasSchemaField = computed(
  () => type.value === 'postgresql' || Boolean(currentEngine.value?.fields.some((field) => field.key === 'schema'))
);
const testWarehouseConfig = {
  name: 'Datamart Vente',
  host: 'postgres-dwh',
  port: '5432',
  database: 'datawarehouse',
  username: 'dwadmin',
  // Mot de passe hors du code source : à fournir via VITE_TEST_DWH_PASSWORD (ou à saisir).
  password: String(import.meta.env.VITE_TEST_DWH_PASSWORD || ''),
  schema: 'dw'
};

const canManage = computed(() => auth.user?.role !== 'Viewer');
const canLoadSchemas = computed(
  () => canManage.value && type.value === 'postgresql' && Boolean(host.value.trim() && database.value.trim() && username.value.trim())
);
const canCreate = computed(() => {
  if (!canManage.value) return false;
  if (type.value === 'file') return editingId.value ? Boolean(file.value || name.value.trim()) : Boolean(file.value);
  return Boolean(name.value.trim()) && (type.value !== 'postgresql' || Boolean(schema.value.trim()));
});

onMounted(() => {
  void store.fetchAll();
  void store.fetchEngines();
});

const resetForm = () => {
  editingId.value = null;
  name.value = '';
  host.value = '';
  port.value = '';
  database.value = '';
  username.value = '';
  password.value = '';
  schema.value = '';
  ssl.value = false;
  sslSkipVerify.value = false;
  availableSchemas.value = [];
  schemaError.value = '';
  testMessage.value = '';
  testOk.value = false;
  file.value = null;
  uploadProgress.value = 0;
};

const onFileSelected = (value: File | File[] | null | undefined) => {
  file.value = (Array.isArray(value) ? value[0] : value) || null;
};

/** Dépôt d'un fichier (nouvelle source) ou nouvelle version / renommage d'une source importée. */
const saveImportedSource = async () => {
  importReport.value = null;
  uploadProgress.value = 0;
  const options = { delimiter: delimiter.value === 'auto' ? undefined : delimiter.value, header: hasHeader.value };
  const onProgress = (percent: number) => (uploadProgress.value = percent);
  try {
    if (editingId.value) {
      const id = editingId.value;
      if (file.value) importReport.value = (await store.replaceFile(id, file.value, options, onProgress)).report;
      const current = store.items.find((item) => item.id === id);
      if (name.value.trim() && name.value.trim() !== current?.name) await store.update(id, { name: name.value.trim() });
    } else if (file.value) {
      const result = await store.importFile(file.value, options, name.value.trim(), onProgress);
      importReport.value = result.report;
      emit('created', result.datasource.id);
    }
    resetForm();
  } catch {
    // message affiché par store.error
  }
};

const startEdit = (item: any) => {
  editingId.value = item.id;
  name.value = item.name;
  type.value = isImportedDatasource(item.type) ? 'file' : item.type;
  schema.value = item.schema || '';
  if (item.schema) {
    availableSchemas.value = [item.schema];
  }
  // Faire défiler vers le haut pour afficher le formulaire
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

const cancelEdit = () => {
  resetForm();
};

const saveDatasource = async () => {
  if (type.value === 'file') return saveImportedSource();
  const safeName = name.value.trim();
  if (!safeName || !canManage.value) return;
  const payload = buildPayload(safeName);
  if (!payload) return;

  if (editingId.value) {
    const updated = await store.update(editingId.value, payload);
    if (updated) {
      resetForm();
    }
    return;
  }

  const created = await store.create(payload);
  if (created) {
    emit('created', created.id);
    resetForm();
  }
};

const promptDelete = (item: any) => {
  sourceToDelete.value = item;
  deleteConfirmOpen.value = true;
};

const confirmDelete = async () => {
  if (!sourceToDelete.value) return;
  deleting.value = true;
  try {
    const id = sourceToDelete.value.id;
    await store.delete(id);
    deleteConfirmOpen.value = false;
    sourceToDelete.value = null;
    if (editingId.value === id) {
      resetForm();
    }
  } finally {
    deleting.value = false;
  }
};

const buildPayload = (fallbackName = 'Datasource Test') => {
  const parsedPort = port.value.trim() ? Number(port.value.trim()) : undefined;
  if (parsedPort !== undefined && (!Number.isInteger(parsedPort) || parsedPort <= 0 || parsedPort > 65535)) {
    testOk.value = false;
    testMessage.value = 'Port must be a valid number between 1 and 65535.';
    return null;
  }

  const credentials: Record<string, unknown> = {};
  if (username.value.trim()) credentials.username = username.value.trim();
  if (password.value.trim()) credentials.password = password.value.trim();

  const connectionConfig: Record<string, unknown> = {};
  if (host.value.trim()) connectionConfig.host = host.value.trim();
  if (parsedPort !== undefined) connectionConfig.port = parsedPort;
  if (database.value.trim()) connectionConfig.database = database.value.trim();
  if (hasSchemaField.value && schema.value.trim()) connectionConfig.schema = schema.value.trim();
  if (ssl.value) {
    connectionConfig.ssl = true;
    if (sslSkipVerify.value) connectionConfig.sslRejectUnauthorized = false;
  }

  return {
    name: name.value.trim() || fallbackName,
    type: type.value as DatasourceType,
    credentials,
    connectionConfig
  };
};

const fillTestWarehouse = () => {
  if (!canManage.value) return;

  type.value = 'postgresql';
  name.value = testWarehouseConfig.name;
  host.value = testWarehouseConfig.host;
  port.value = testWarehouseConfig.port;
  database.value = testWarehouseConfig.database;
  username.value = testWarehouseConfig.username;
  password.value = testWarehouseConfig.password;
  schema.value = testWarehouseConfig.schema;
  availableSchemas.value = [testWarehouseConfig.schema];
  schemaError.value = '';
  testMessage.value = '';
  testOk.value = false;
};

const testConnection = async () => {
  if (!canManage.value) return;
  const payload = buildPayload();
  if (!payload) return;
  const result = await store.testConnection(payload);
  testOk.value = result.ok;
  testMessage.value = result.message;
  emit('tested', result.ok);
};

const loadSchemas = async () => {
  if (!canLoadSchemas.value) return;
  loadingSchemas.value = true;
  schemaError.value = '';
  const payload = buildPayload();
  if (!payload) {
    loadingSchemas.value = false;
    return;
  }

  try {
    const result = await store.fetchSchemas(payload);
    availableSchemas.value = result.schemas;
    schema.value = result.defaultSchema || result.schemas[0] || schema.value;
    if (!result.schemas.length) {
      schemaError.value = 'Aucun schema utilisateur trouve pour cette connexion.';
    }
  } finally {
    loadingSchemas.value = false;
  }
};

const formatDate = (value: string) => new Date(value).toLocaleString();

const selectDatasource = (id: string) => {
  store.setSelected(id);
  emit('selected', id);
};
</script>

<style scoped>
.datasource-manager {
  background: var(--askme-panel-gradient) !important;
  border: 1px solid var(--askme-border);
  box-shadow: var(--askme-shadow);
}

.datasource-manager :deep(.v-list-item) {
  border-radius: 8px !important;
  margin-bottom: 6px;
  transition: transform 180ms ease, background 180ms ease;
}

.datasource-manager :deep(.v-list-item:hover) {
  transform: translateX(3px);
  background: var(--askme-hover-surface);
}

.import-report-table {
  background: transparent !important;
}

.datasource-manager :deep(.v-list-item--active) {
  background: var(--askme-active-surface);
  border: 1px solid var(--askme-border-strong);
}
</style>
