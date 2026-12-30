<template>
  <div class="space-y-4">
    <!-- 1. Sources enregistrées -->
    <template v-if="stage === 'list'">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="mr-auto text-base font-semibold">Vos sources</h3>
        <Button v-if="canManage" variant="ghost" size="sm" title="Remplir avec l'entrepôt de test" @click="fillTestWarehouse">
          <DatabaseZap /> Entrepôt de test
        </Button>
        <Button variant="outline" size="sm" :disabled="store.loading" @click="store.fetchAll">
          <RefreshCw :class="store.loading && 'animate-spin'" /> Actualiser
        </Button>
        <Button v-if="canManage" size="sm" @click="startCreate"><Plus /> Ajouter une source</Button>
      </div>

      <ul v-if="store.items.length" class="divide-y rounded-xl border bg-card" aria-label="Sources de données">
        <li
          v-for="item in store.items"
          :key="item.id"
          :class="['flex items-center gap-3 p-3', store.selectedId === item.id && 'bg-accent/50']"
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            :aria-current="store.selectedId === item.id ? 'true' : undefined"
            @click="selectDatasource(item.id)"
          >
            <EngineLogo :engine="logoOf(item.type)" size="sm" />
            <span class="min-w-0">
              <span class="block truncate text-sm font-medium">{{ item.name }}</span>
              <span class="block truncate text-xs text-muted-foreground">
                {{ engineLabel(item.type) }}<template v-if="item.schema"> · schéma {{ item.schema }}</template> · {{ formatDate(item.createdAt) }}
              </span>
            </span>
          </button>
          <Check v-if="store.selectedId === item.id" class="size-4 text-primary" aria-label="Source active" />
          <Badge :variant="isQueryableDatasource(item.type) ? 'secondary' : 'outline'" class="hidden sm:inline-flex">
            {{ isQueryableDatasource(item.type) ? 'Requêtage interactif' : 'Profilage seul' }}
          </Badge>
          <Button v-if="canManage" variant="ghost" size="icon" :aria-label="`Modifier ${item.name}`" @click="startEdit(item)">
            <Pencil />
          </Button>
          <Button v-if="canManage" variant="ghost" size="icon" :aria-label="`Supprimer ${item.name}`" class="text-destructive hover:text-destructive" @click="promptDelete(item)">
            <Trash2 />
          </Button>
        </li>
      </ul>
      <p v-else-if="!store.loading" class="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
        Aucune source pour l'instant.
      </p>
    </template>

    <!-- 2. Choix du type de source -->
    <template v-else-if="stage === 'pick'">
      <div class="flex items-center gap-2">
        <Button v-if="store.items.length" variant="ghost" size="sm" @click="closeForm"><ArrowLeft /> Vos sources</Button>
        <h3 class="text-base font-semibold">Choisir le type de source</h3>
      </div>
      <SourceTypePicker :engines="engines" :model-value="type" @update:model-value="chooseType" />
    </template>

    <!-- 3. Paramètres de connexion / dépôt du fichier -->
    <form v-else class="space-y-5" @submit.prevent="saveDatasource">
      <div class="flex items-center gap-3">
        <EngineLogo :engine="type" />
        <div class="min-w-0">
          <h3 class="text-base font-semibold">
            {{ editingId ? 'Modifier la source' : 'Nouvelle source' }} · {{ currentEngine?.label || type }}
          </h3>
          <p v-if="currentEngine?.note && type !== 'file'" class="text-xs text-muted-foreground">{{ currentEngine.note }}</p>
        </div>
        <Button v-if="!editingId" type="button" variant="ghost" size="sm" class="ml-auto" @click="stage = 'pick'">Changer de type</Button>
      </div>

      <Alert v-if="currentEngine?.verified === false && type !== 'file'">
        <AlertTriangle />
        <AlertTitle>Compatibilité non vérifiée</AlertTitle>
        <AlertDescription>Ce préréglage n'a pas été testé sur un vrai serveur.</AlertDescription>
      </Alert>
      <Alert v-if="currentEngine?.mode === 'profiling'">
        <Info />
        <AlertTitle>Profilage uniquement</AlertTitle>
        <AlertDescription>
          L'exploration et la modélisation sémantique sont possibles. Les questions en langage naturel (Text-to-SQL) sont réservées
          aux bases SQL et aux fichiers importés.
        </AlertDescription>
      </Alert>

      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div class="grid gap-2 sm:col-span-2">
          <Label for="ds-name">{{ type === 'file' ? 'Nom de la source (par défaut : nom du fichier)' : 'Nom de la connexion' }}</Label>
          <Input id="ds-name" v-model="name" autocomplete="off" />
        </div>

        <template v-if="type === 'file'">
          <div class="grid gap-2 sm:col-span-2">
            <Label for="ds-file">{{ editingId ? 'Nouvelle version du fichier (facultatif)' : 'Fichier CSV ou XLSX' }}</Label>
            <Input id="ds-file" type="file" accept=".csv,.xlsx" @change="onFileSelected" />
            <p v-if="file" class="text-xs text-muted-foreground">{{ file.name }} · {{ formatSize(file.size) }}</p>
          </div>
          <div class="grid gap-2">
            <Label for="ds-delimiter">Séparateur (CSV)</Label>
            <Select v-model="delimiter">
              <SelectTrigger id="ds-delimiter" class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="item in delimiterItems" :key="item.value" :value="item.value">{{ item.title }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="flex items-end gap-2 pb-2">
            <Checkbox id="ds-header" v-model="hasHeader" />
            <Label for="ds-header">Première ligne = en-têtes</Label>
          </div>
          <p class="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
            Le fichier est copié dans une base dédiée (une table par feuille), puis s'interroge comme une base PostgreSQL.
            Limites : 50 Mo, 1 000 000 de lignes, 200 colonnes, 20 feuilles. Les fichiers .xls sont à enregistrer en .xlsx.
          </p>
          <Progress v-if="store.creating && uploadProgress < 100" :model-value="uploadProgress" class="sm:col-span-2 lg:col-span-4" />
        </template>

        <template v-else>
          <div v-if="hasField('host')" class="grid gap-2 sm:col-span-2 lg:col-span-1">
            <Label for="ds-host">{{ fieldLabel('host', 'Hôte') }}</Label>
            <Input id="ds-host" v-model="host" placeholder="localhost" autocomplete="off" />
          </div>
          <div v-if="hasField('port')" class="grid gap-2">
            <Label for="ds-port">Port</Label>
            <Input id="ds-port" v-model="port" inputmode="numeric" :placeholder="String(currentEngine?.defaultPort ?? '')" />
          </div>
          <div v-if="hasField('database')" class="grid gap-2">
            <Label for="ds-database">{{ fieldLabel('database', 'Base de données') }}</Label>
            <Input id="ds-database" v-model="database" :placeholder="fieldPlaceholder('database')" autocomplete="off" />
          </div>
          <div v-if="hasField('username')" class="grid gap-2">
            <Label for="ds-username">{{ fieldLabel('username', 'Utilisateur') }}</Label>
            <Input id="ds-username" v-model="username" autocomplete="off" />
          </div>
          <div v-if="hasField('password')" class="grid gap-2">
            <Label for="ds-password">{{ fieldLabel('password', 'Mot de passe') }}</Label>
            <Input id="ds-password" v-model="password" type="password" autocomplete="new-password" />
          </div>
          <div v-for="field in extraFields" :key="field.key" :class="['grid gap-2', field.multiline && 'sm:col-span-2 lg:col-span-4']">
            <Label :for="`ds-${field.key}`">{{ field.label }}</Label>
            <Textarea v-if="field.multiline" :id="`ds-${field.key}`" v-model="extra[field.key]" :placeholder="field.placeholder" rows="3" />
            <Input
              v-else
              :id="`ds-${field.key}`"
              v-model="extra[field.key]"
              :placeholder="field.placeholder"
              :type="field.secret ? 'password' : 'text'"
              autocomplete="off"
            />
          </div>
          <div v-if="hasSchemaField" class="grid gap-2 sm:col-span-2">
            <Label for="ds-schema">{{ effectiveType === 'postgresql' ? 'Schéma PostgreSQL' : fieldLabel('schema', 'Schéma') }}</Label>
            <div class="flex gap-2">
              <Input
                id="ds-schema"
                v-model="schema"
                list="ds-schema-options"
                placeholder="Choisir ou saisir un schéma"
                :aria-invalid="effectiveType === 'postgresql' && !schema.trim() ? 'true' : undefined"
                autocomplete="off"
              />
              <datalist id="ds-schema-options">
                <option v-for="item in availableSchemas" :key="item" :value="item" />
              </datalist>
              <Button v-if="effectiveType === 'postgresql'" type="button" variant="outline" :disabled="!canLoadSchemas || loadingSchemas" @click="loadSchemas">
                <Loader2 v-if="loadingSchemas" class="animate-spin" /> Charger les schémas
              </Button>
            </div>
          </div>
          <div v-if="hasField('host')" class="flex items-center gap-2 sm:col-span-2">
            <Checkbox id="ds-ssl" v-model="ssl" :disabled="Boolean(currentEngine?.sslRequired)" />
            <Label for="ds-ssl">Connexion chiffrée (SSL/TLS){{ currentEngine?.sslRequired ? ' — imposée' : '' }}</Label>
          </div>
          <div v-if="ssl" class="flex items-center gap-2 sm:col-span-2">
            <Checkbox id="ds-ssl-skip" v-model="sslSkipVerify" />
            <Label for="ds-ssl-skip">Accepter un certificat non vérifié (auto-signé)</Label>
          </div>
        </template>
      </div>

      <Alert v-if="schemaError">
        <AlertTriangle />
        <AlertDescription>{{ schemaError }}</AlertDescription>
      </Alert>
      <Alert v-if="store.error" variant="destructive">
        <AlertCircle />
        <AlertDescription>{{ store.error }}</AlertDescription>
      </Alert>

      <div class="flex flex-wrap items-center gap-2 border-t pt-4">
        <template v-if="type !== 'file'">
          <Button type="button" variant="outline" :disabled="!canManage || store.testing" @click="testConnection">
            <Loader2 v-if="store.testing" class="animate-spin" /><Plug v-else /> Tester la connexion
          </Button>
          <span v-if="testMessage" role="status" :class="['flex items-center gap-1 text-sm', testOk ? 'text-primary' : 'text-destructive']">
            <Check v-if="testOk" class="size-4" /><X v-else class="size-4" /> {{ testMessage }}
          </span>
        </template>
        <div class="ml-auto flex gap-2">
          <Button type="button" variant="ghost" @click="closeForm">Annuler</Button>
          <Button type="submit" :disabled="!canCreate || store.creating">
            <Loader2 v-if="store.creating" class="animate-spin" />
            {{ editingId ? 'Enregistrer' : type === 'file' ? 'Importer le fichier' : 'Ajouter la source' }}
          </Button>
        </div>
      </div>
    </form>

    <Alert v-if="!canManage">
      <Info />
      <AlertDescription>Le rôle lecteur a un accès en lecture seule.</AlertDescription>
    </Alert>

    <!-- Rapport du dernier import de fichier -->
    <Alert v-if="importReport" class="relative">
      <Check />
      <AlertTitle>
        {{ importReport.fileName }} importé
        <span v-if="importReport.encoding" class="font-normal text-muted-foreground"> · encodage {{ importReport.encoding }}</span>
        <span v-if="importReport.delimiter" class="font-normal text-muted-foreground">
          · séparateur « {{ importReport.delimiter === '\t' ? 'tabulation' : importReport.delimiter }} »
        </span>
      </AlertTitle>
      <AlertDescription class="space-y-3">
        <div v-for="table in importReport.tables" :key="table.name" class="w-full space-y-1">
          <p>
            Table <code class="font-mono text-xs">{{ table.name }}</code>
            <span v-if="table.sourceName !== table.name"> (« {{ table.sourceName }} »)</span> :
            {{ table.rowCount.toLocaleString() }} ligne(s)
            <span v-if="table.eda?.totalRowsExcluded" class="text-muted-foreground">
              · {{ table.eda.totalRowsExcluded }} ligne(s) de total écartée(s)
            </span>
            <span v-if="table.eda?.duplicateRows" class="text-muted-foreground"> · {{ table.eda.duplicateRows }} doublon(s)</span>
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Colonne d'origine</TableHead>
                <TableHead>Nom SQL</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Rôle</TableHead>
                <TableHead class="text-right">Vides</TableHead>
                <TableHead>Exemple</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="column in table.columns" :key="column.name">
                <TableCell>{{ column.originalName }}</TableCell>
                <TableCell><code class="font-mono text-xs">{{ column.name }}</code></TableCell>
                <TableCell>{{ column.type }}</TableCell>
                <TableCell>
                  <Badge v-if="column.role" :variant="column.derivedFrom ? 'default' : 'secondary'">
                    {{ ROLE_LABELS[column.role] }}{{ column.derivedFrom ? ' produite' : '' }}
                  </Badge>
                  <span v-else>—</span>
                  <span v-if="column.profile?.outliers" class="ml-1 text-xs text-muted-foreground">
                    {{ column.profile.outliers }} aberrante(s)
                  </span>
                </TableCell>
                <TableCell class="text-right tabular-nums">{{ column.profile ? column.profile.empty.toLocaleString() : '—' }}</TableCell>
                <TableCell>{{ column.example ?? '—' }}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </div>
        <ul v-if="importReport.warnings.length" class="list-disc pl-4">
          <li v-for="warning in importReport.warnings" :key="warning">{{ warning }}</li>
        </ul>
      </AlertDescription>
      <Button variant="ghost" size="icon" class="absolute top-2 right-2 size-7" aria-label="Fermer le rapport" @click="importReport = null">
        <X />
      </Button>
    </Alert>

    <!-- Confirmation de suppression en cascade -->
    <Dialog v-model:open="deleteConfirmOpen">
      <DialogContent class="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Supprimer la source de données ?</DialogTitle>
          <DialogDescription>
            La source <strong class="text-foreground">{{ sourceToDelete?.name }}</strong> sera supprimée définitivement, avec sa couche
            sémantique, ses KPI, synonymes et index vectoriels<span v-if="sourceToDelete && isImportedDatasource(sourceToDelete.type)">, ainsi que les données importées du fichier</span>.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" @click="deleteConfirmOpen = false">Annuler</Button>
          <Button variant="destructive" :disabled="deleting" @click="confirmDelete">
            <Loader2 v-if="deleting" class="animate-spin" /> Supprimer définitivement
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { AlertCircle, AlertTriangle, ArrowLeft, Check, DatabaseZap, Info, Loader2, Pencil, Plug, Plus, RefreshCw, Trash2, X } from '@lucide/vue';
import EngineLogo from '../datasources/EngineLogo.vue';
import SourceTypePicker from '../datasources/SourceTypePicker.vue';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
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
const ROLE_LABELS = { dimension: 'Dimension', measure: 'Mesure', date: 'Date', identifier: 'Identifiant', attribute: 'Attribut' } as const;
/** Étape de l'écran : liste des sources, choix du type (grille de logos), puis formulaire. */
const stage = ref<'list' | 'pick' | 'form'>('list');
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
const currentEngine = computed(() => engines.value.find((engine) => engine.id === type.value));
/** Type enregistré : celui du moteur d'un préréglage (Supabase → postgresql), sinon le type choisi. */
const effectiveType = computed(() => currentEngine.value?.engine || type.value);
const STANDARD_FIELDS = ['host', 'port', 'database', 'schema', 'username', 'password'];
const engineField = (key: string) => currentEngine.value?.fields.find((field) => field.key === key);
// Catalogue indisponible (fields vide) : formulaire PostgreSQL habituel.
const hasField = (key: string) => !currentEngine.value?.fields.length || Boolean(engineField(key));
const fieldLabel = (key: string, fallback: string) => engineField(key)?.label || fallback;
const fieldPlaceholder = (key: string) => engineField(key)?.placeholder;
const extraFields = computed(() => (currentEngine.value?.fields || []).filter((field) => !STANDARD_FIELDS.includes(field.key)));
const extra = ref<Record<string, string>>({});
const hasSchemaField = computed(() => effectiveType.value === 'postgresql' || Boolean(engineField('schema')));
watch(currentEngine, (engine) => {
  if (engine?.sslRequired) ssl.value = true;
});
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
  () => canManage.value && effectiveType.value === 'postgresql' && Boolean(host.value.trim() && database.value.trim() && username.value.trim())
);
const canCreate = computed(() => {
  if (!canManage.value) return false;
  if (type.value === 'file') return editingId.value ? Boolean(file.value || name.value.trim()) : Boolean(file.value);
  return Boolean(name.value.trim()) && (effectiveType.value !== 'postgresql' || Boolean(schema.value.trim()));
});

onMounted(async () => {
  void store.fetchEngines();
  await store.fetchAll();
  if (!store.items.length) stage.value = 'pick';
});

/** Logo d'une source enregistrée : un fichier importé (csv / excel) prend le logo « fichier ». */
const logoOf = (sourceType: string) => (isImportedDatasource(sourceType as DatasourceType) ? 'file' : sourceType);
const engineLabel = (sourceType: string) =>
  isImportedDatasource(sourceType as DatasourceType)
    ? 'Fichier importé'
    : engines.value.find((engine) => engine.id === sourceType)?.label || sourceType.toUpperCase();

const startCreate = () => {
  resetForm();
  stage.value = 'pick';
};

const chooseType = (id: string) => {
  type.value = id;
  ssl.value = Boolean(engines.value.find((engine) => engine.id === id)?.sslRequired);
  stage.value = 'form';
};

const closeForm = () => {
  resetForm();
  stage.value = 'list';
};

const resetForm = () => {
  editingId.value = null;
  name.value = '';
  host.value = '';
  port.value = '';
  database.value = '';
  username.value = '';
  password.value = '';
  schema.value = '';
  ssl.value = Boolean(currentEngine.value?.sslRequired);
  sslSkipVerify.value = false;
  extra.value = {};
  availableSchemas.value = [];
  schemaError.value = '';
  testMessage.value = '';
  testOk.value = false;
  file.value = null;
  uploadProgress.value = 0;
};

const onFileSelected = (event: Event) => {
  file.value = (event.target as HTMLInputElement).files?.[0] || null;
};
const formatSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} Ko` : `${(bytes / 1024 / 1024).toFixed(1)} Mo`);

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
    closeForm();
  } catch {
    // message affiché par store.error
  }
};

const startEdit = (item: any) => {
  resetForm();
  stage.value = 'form';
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

const cancelEdit = () => closeForm();

const saveDatasource = async () => {
  if (type.value === 'file') return saveImportedSource();
  const safeName = name.value.trim();
  if (!safeName || !canManage.value) return;
  const payload = buildPayload(safeName);
  if (!payload) return;

  if (editingId.value) {
    const updated = await store.update(editingId.value, payload);
    if (updated) closeForm();
    return;
  }

  const created = await store.create(payload);
  if (created) {
    emit('created', created.id);
    closeForm();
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
      closeForm();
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
  else if (currentEngine.value?.engine && currentEngine.value.defaultPort) connectionConfig.port = currentEngine.value.defaultPort; // préréglage : son port
  for (const field of extraFields.value) {
    const value = String(extra.value[field.key] || '').trim();
    if (value) (field.secret ? credentials : connectionConfig)[field.key] = value;
  }
  if (database.value.trim()) connectionConfig.database = database.value.trim();
  if (hasSchemaField.value && schema.value.trim()) connectionConfig.schema = schema.value.trim();
  if (ssl.value) {
    connectionConfig.ssl = true;
    if (sslSkipVerify.value) connectionConfig.sslRejectUnauthorized = false;
  }

  return {
    name: name.value.trim() || fallbackName,
    type: effectiveType.value as DatasourceType,
    credentials,
    connectionConfig
  };
};

const fillTestWarehouse = () => {
  if (!canManage.value) return;

  resetForm();
  stage.value = 'form';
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

const formatDate = (value: string) => new Date(value).toLocaleDateString();

const selectDatasource = (id: string) => {
  store.setSelected(id);
  emit('selected', id);
};
</script>