<template>
  <section class="dataset-workbench">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div class="space-y-1">
        <h2 class="text-2xl font-semibold tracking-tight">Explorateur de données</h2>
        <p class="text-sm text-muted-foreground">Schémas, relations entre tables et aperçu des lignes.</p>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <Button v-if="fromWorkflow" variant="outline" size="sm" as-child>
          <RouterLink :to="{ path: '/datasources', query: { step: 'explore' } }"><ArrowLeft /> Parcours</RouterLink>
        </Button>
        <Select :model-value="activeDatasourceId || undefined" @update:model-value="(value) => changeDatasource(String(value))">
          <SelectTrigger class="w-56" aria-label="Source de données"><DatabaseIcon class="text-muted-foreground" /><SelectValue placeholder="Choisir une source" /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="item in datasourceOptions" :key="item.value" :value="item.value">{{ item.title }}</SelectItem>
          </SelectContent>
        </Select>
        <Select v-if="schemaOptions.length" :model-value="selectedSchema || undefined" @update:model-value="(value) => changeSchema(String(value))">
          <SelectTrigger class="w-44" aria-label="Schéma"><SelectValue placeholder="Choisir un schéma" /></SelectTrigger>
          <SelectContent>
            <SelectItem v-for="item in schemaOptions" :key="item.value" :value="item.value">{{ item.title }}</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" :disabled="explorer.loadingSchema" @click="refreshSchema">
          <RefreshCw :class="explorer.loadingSchema && 'animate-spin'" /> Actualiser
        </Button>
      </div>
    </div>

    <div v-if="!activeDatasourceId" class="flex flex-col items-center gap-3 rounded-xl border border-dashed p-10 text-center">
      <DatabaseIcon class="size-10 text-muted-foreground" />
      <h3 class="text-lg font-semibold">Sélectionnez ou connectez une source</h3>
      <p class="max-w-md text-sm text-muted-foreground">L'explorateur a besoin d'une source active pour construire le graphe des relations.</p>
      <Button @click="router.push('/datasources')"><Plus /> Ajouter une source</Button>
    </div>

    <Alert v-else-if="explorer.error" class="workbench-alert">
      <AlertTriangle />
      <AlertDescription>{{ explorer.error }} Un schéma de démonstration est affiché tant que la source est indisponible.</AlertDescription>
    </Alert>

    <dl v-if="activeDatasourceId" class="grid grid-cols-2 gap-3 sm:grid-cols-5">
      <div v-for="stat in stats" :key="stat.label" class="rounded-xl border bg-card px-4 py-3">
        <dt class="text-xs text-muted-foreground">{{ stat.label }}</dt>
        <dd class="text-xl font-semibold tabular-nums">{{ stat.value }}</dd>
      </div>
    </dl>

    <div v-if="activeDatasourceId && explorer.loadingSchema" class="loading-layout">
      <Skeleton class="h-96 rounded-xl" />
      <Skeleton class="h-96 rounded-xl" />
      <Skeleton class="h-96 rounded-xl" />
    </div>

    <div
      v-else-if="activeDatasourceId"
      ref="explorerLayoutRef"
      class="explorer-layout"
      :class="{ 'explorer-layout--fullscreen': isFullscreen }"
    >
      <SchemaExplorerPanel
        v-model:search-term="explorer.searchTerm"
        :tables="explorer.filteredTables"
        :selected-table-name="explorer.selectedTableName"
        :expanded-tables="explorer.expandedTables"
        @select-table="selectTable"
        @toggle-table="explorer.toggleExpanded"
      />

      <main class="graph-stage">
        <div class="graph-toolbar">
          <div class="min-w-0">
            <h3 class="truncate text-base font-semibold">{{ explorer.selectedTableName || 'Graphe du schéma' }}</h3>
            <p class="text-xs text-muted-foreground">{{ explorer.schemaStats.relationships }} relation(s) · disposition en étoile</p>
          </div>
          <div class="toolbar-actions">
            <div class="relative">
              <Search class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input v-model="explorer.searchTerm" class="h-8 w-48 pl-8" placeholder="Rechercher dans le graphe" aria-label="Rechercher dans le graphe" />
            </div>
            <Button variant="ghost" size="icon" aria-label="Ajuster le graphe à l'écran" title="Ajuster le graphe à l'écran" @click="fitGraph"><Scan /></Button>
            <Button
              variant="ghost"
              size="icon"
              :aria-label="explorer.compactNodes ? 'Nœuds détaillés' : 'Nœuds compacts'"
              :title="explorer.compactNodes ? 'Nœuds détaillés' : 'Nœuds compacts'"
              @click="toggleCompact"
            >
              <Rows3 v-if="explorer.compactNodes" /><Rows2 v-else />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              :aria-label="isFullscreen ? 'Quitter le plein écran' : 'Afficher en plein écran'"
              :title="isFullscreen ? 'Quitter le plein écran' : 'Afficher en plein écran'"
              @click="toggleFullscreen"
            >
              <Minimize v-if="isFullscreen" /><Maximize v-else />
            </Button>
          </div>
        </div>

        <div ref="flowShellRef" class="flow-shell">
          <VueFlow
            :nodes="explorer.graphNodes"
            :edges="explorer.graphEdges"
            :node-types="nodeTypes"
            :default-viewport="{ x: 40, y: 40, zoom: 0.86 }"
            :min-zoom="0.25"
            :max-zoom="1.6"
            fit-view-on-init
            class="schema-flow"
            @node-click="handleNodeClick"
            @edge-click="handleEdgeClick"
            @pane-ready="fitGraph"
          >
            <Background :gap="28" :size="1.2" :color="flowBackgroundColor" />
            <MiniMap
              pannable
              zoomable
              class="schema-minimap"
              :node-color="miniMapNodeColor"
              :mask-color="miniMapMaskColor"
            />
            <Controls class="schema-controls">
              <template #icon-zoom-in><Plus role="img" aria-label="Zoom avant" /></template>
              <template #icon-zoom-out><Minus role="img" aria-label="Zoom arrière" /></template>
              <template #icon-fit-view><Maximize role="img" aria-label="Ajuster le graphe à la vue" /></template>
              <template #icon-unlock><LockOpen role="img" aria-label="Verrouiller le graphe" /></template>
              <template #icon-lock><Lock role="img" aria-label="Déverrouiller le graphe" /></template>
            </Controls>
          </VueFlow>

          <Alert v-if="!explorer.schemaStats.relationships" class="no-relations-alert">
            <Info />
            <AlertDescription>
              Aucune clé étrangère détectée. Ajoutez des contraintes FOREIGN KEY ou des colonnes *_id / *_key pour permettre la déduction automatique.
            </AlertDescription>
          </Alert>

          <div
            v-if="contextMenu.open"
            class="node-context-menu"
            :style="{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }"
            @click.stop
          >
            <p>{{ contextMenu.tableName }}</p>
            <button type="button" @click="openPreviewPopup(contextMenu.tableName)">
              <TableProperties class="size-4" />
              Afficher les données
            </button>
            <button type="button" @click="askAiFromContext">
              <Sparkles class="size-4" />
              Demander à AskMe Copilot
            </button>
          </div>

          <RelationshipDetailsPanel
            :relationship="explorer.selectedRelationship"
            @close="explorer.selectRelationship(null)"
          />
        </div>
      </main>

      <section v-if="previewDialogOpen" class="preview-floating-window" aria-label="Table data popup">
        <div class="preview-floating-bar">
          <div class="preview-floating-title">
            <TableProperties class="size-4" />
            <strong>{{ explorer.selectedTable?.name || 'Data Preview' }}</strong>
          </div>
          <div class="preview-tags" aria-label="Table metadata">
            <Badge v-for="tag in previewTags" :key="tag.label" variant="secondary">{{ tag.label }} : {{ tag.value }}</Badge>
          </div>
          <Button
            v-if="explorer.selectedTable"
            variant="ghost"
            size="icon"
            aria-label="Demander à AskMe Copilot"
            title="Demander à AskMe Copilot"
            @click="askAiAboutTable(explorer.selectedTable.name)"
          >
            <Sparkles />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Fermer l'aperçu" @click="closePreviewPopup"><X /></Button>
        </div>
        <DataPreviewGrid
          compact
          class="preview-floating-grid"
          :table="explorer.selectedTable"
          :preview="explorer.preview"
          :loading="explorer.loadingPreview"
          @ask-ai="askAiAboutTable"
        />
      </section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { AlertTriangle, ArrowLeft, Database as DatabaseIcon, Info, Lock, LockOpen, Maximize, Minimize, Minus, Plus, RefreshCw, Rows2, Rows3, Scan, Search, Sparkles, TableProperties, X } from '@lucide/vue';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { themeMode } from '@/composables/useAppTheme';
import { VueFlow, useVueFlow, type NodeTypesObject } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import { MiniMap } from '@vue-flow/minimap';
import type { EdgeMouseEvent, NodeMouseEvent } from '@vue-flow/core';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import '@vue-flow/controls/dist/style.css';
import '@vue-flow/minimap/dist/style.css';
import SchemaExplorerPanel from '../schema/SchemaExplorerPanel.vue';
import TableNode from '../schema/TableNode.vue';
import RelationshipDetailsPanel from '../schema/RelationshipDetailsPanel.vue';
import DataPreviewGrid from '../schema/DataPreviewGrid.vue';
import { useDatasourceStore } from '../../stores/datasource.store';
import { useDatasetExplorerStore } from '../../stores/datasetExplorer.store';

const route = useRoute();
const router = useRouter();
const datasource = useDatasourceStore();
const explorer = useDatasetExplorerStore();
const { fitView } = useVueFlow();
const previewDialogOpen = ref(false);
const flowShellRef = ref<HTMLElement | null>(null);
const explorerLayoutRef = ref<HTMLElement | null>(null);
const isFullscreen = ref(false);
const contextMenu = reactive({
  open: false,
  x: 0,
  y: 0,
  tableName: ''
});

// Vue Flow attend un composant de nœud générique ; TableNode a ses propres props typées.
const nodeTypes = {
  tableNode: markRaw(TableNode) as unknown as NodeTypesObject[string]
};

const activeDatasourceId = computed(() => {
  const sourceId = route.params.sourceId;
  if (typeof sourceId === 'string' && sourceId && sourceId !== 'default') return sourceId;
  return datasource.selectedId;
});

const querySchema = computed(() => {
  const value = route.query.schema;
  return typeof value === 'string' ? value : '';
});
const fromWorkflow = computed(() => route.query.from === 'workflow');

const stats = computed(() => [
  { label: 'Schéma actif', value: selectedSchema.value || '—' },
  { label: 'Tables', value: explorer.schemaStats.tables },
  { label: 'Colonnes', value: explorer.schemaStats.columns },
  { label: 'Relations', value: explorer.schemaStats.relationships },
  { label: 'Tables de faits', value: explorer.schemaStats.facts }
]);

const datasourceOptions = computed(() =>
  datasource.items.map((item) => ({
    title: item.name,
    value: item.id
  }))
);

const schemaOptions = computed(() => {
  return explorer.availableSchemas.map((schema) => ({
    title: `${schema} schema`,
    value: schema
  }));
});

const selectedSchema = computed(() => explorer.schemaFilter);
const previewTags = computed(() => {
  const table = explorer.selectedTable;
  if (!table) return [];

  const primaryKey = table.columns.find((column) => column.isPrimaryKey)?.name || 'None';
  const foreignKeyCount = table.columns.filter((column) => column.isForeignKey).length;
  const rowCount = explorer.preview?.metadata.rowCount ?? table.rowCount ?? 'N/A';

  return [
    { label: 'Schema', value: table.schema || 'public' },
    { label: 'Columns', value: String(table.columns.length) },
    { label: 'Rows', value: String(rowCount) },
    { label: 'PK', value: primaryKey },
    { label: 'FK', value: String(foreignKeyCount) }
  ];
});

const isDark = computed(() => themeMode.value === 'dark');
const flowBackgroundColor = computed(() => (isDark.value ? 'rgba(151, 255, 221, 0.16)' : 'rgba(15, 23, 42, 0.14)'));
const miniMapNodeColor = computed(() => (isDark.value ? 'rgba(32, 242, 182, 0.72)' : 'rgba(14, 164, 114, 0.72)'));
const miniMapMaskColor = computed(() => (isDark.value ? 'rgba(3, 7, 13, 0.34)' : 'rgba(245, 251, 252, 0.42)'));

const loadActiveSchema = async () => {
  if (!activeDatasourceId.value) return;
  await explorer.loadSchema(activeDatasourceId.value);
  if (querySchema.value && explorer.availableSchemas.includes(querySchema.value)) {
    explorer.setSchemaFilter(querySchema.value);
  }
  if (explorer.schemaFilter && route.query.schema !== explorer.schemaFilter) {
    await router.replace({
      query: {
        ...route.query,
        schema: explorer.schemaFilter
      }
    });
  }
  await nextTick();
  fitGraph();
};

onMounted(async () => {
  window.addEventListener('askme:schema-node-context', handleNodeContextMenu as EventListener);
  window.addEventListener('click', closeContextMenu);
  window.addEventListener('keydown', handleKeydown);
  document.addEventListener('fullscreenchange', handleFullscreenChange);
  if (!datasource.items.length) {
    await datasource.fetchAll();
  }
  await loadActiveSchema();
});

onBeforeUnmount(() => {
  window.removeEventListener('askme:schema-node-context', handleNodeContextMenu as EventListener);
  window.removeEventListener('click', closeContextMenu);
  window.removeEventListener('keydown', handleKeydown);
  document.removeEventListener('fullscreenchange', handleFullscreenChange);
});

watch(
  () => activeDatasourceId.value,
  async (value, previous) => {
    if (!value || value === previous) return;
    await loadActiveSchema();
  }
);

watch(
  () => querySchema.value,
  (value) => {
    if (!value || !explorer.availableSchemas.includes(value) || value === explorer.schemaFilter) return;
    explorer.setSchemaFilter(value);
    void nextTick().then(fitGraph);
  }
);

const refreshSchema = async () => {
  await loadActiveSchema();
};

const changeDatasource = async (value: string) => {
  if (!value) return;
  datasource.setSelected(value);
  await router.push({
    path: `/datasets/${value}`,
    query: fromWorkflow.value ? { from: 'workflow' } : {}
  });
};

const changeSchema = async (schema: string | null) => {
  if (!schema) return;
  explorer.setSchemaFilter(schema);
  await router.replace({
    query: {
      ...route.query,
      schema
    }
  });
  await nextTick();
  fitGraph();
};

const selectTable = async (tableName: string) => {
  await explorer.selectTable(tableName);
  await nextTick();
  fitGraph();
};

const handleNodeClick = async (event: NodeMouseEvent) => {
  await selectTable(event.node.id);
};

const handleEdgeClick = (event: EdgeMouseEvent) => {
  explorer.selectRelationship(event.edge.data || null);
  closeContextMenu();
};

const fitGraph = () => {
  window.requestAnimationFrame(() => {
    fitView({ padding: 0.18, duration: 650, maxZoom: 1.08 });
  });
};

const toggleCompact = () => {
  explorer.toggleCompactNodes();
  fitGraph();
};

const toggleFullscreen = async () => {
  closeContextMenu();
  const layout = explorerLayoutRef.value;

  if (!isFullscreen.value) {
    if (layout?.requestFullscreen) {
      try {
        await layout.requestFullscreen();
      } catch {
        isFullscreen.value = true;
      }
    } else {
      isFullscreen.value = true;
    }
  } else if (document.fullscreenElement) {
    await document.exitFullscreen();
  } else {
    isFullscreen.value = false;
  }

  await nextTick();
  fitGraph();
};

const handleFullscreenChange = () => {
  isFullscreen.value = document.fullscreenElement === explorerLayoutRef.value;
  void nextTick().then(fitGraph);
};

const handleKeydown = (event: KeyboardEvent) => {
  if (event.key !== 'Escape') return;
  if (previewDialogOpen.value) {
    closePreviewPopup();
    return;
  }
  if (!isFullscreen.value || document.fullscreenElement) return;
  isFullscreen.value = false;
  closeContextMenu();
  void nextTick().then(fitGraph);
};

const handleNodeContextMenu = async (event: Event) => {
  const customEvent = event as CustomEvent<{ tableName: string; x: number; y: number }>;
  const shell = flowShellRef.value;
  const rect = shell?.getBoundingClientRect();
  const margin = 14;
  const menuWidth = 286;
  const menuHeight = 132;
  const localX = rect ? customEvent.detail.x - rect.left : customEvent.detail.x;
  const localY = rect ? customEvent.detail.y - rect.top : customEvent.detail.y;
  const maxX = rect ? rect.width - menuWidth - margin : window.innerWidth - menuWidth - margin;
  const maxY = rect ? rect.height - menuHeight - margin : window.innerHeight - menuHeight - margin;

  contextMenu.tableName = customEvent.detail.tableName;
  contextMenu.x = Math.max(margin, Math.min(localX, maxX));
  contextMenu.y = Math.max(margin, Math.min(localY, maxY));
  contextMenu.open = true;
  await explorer.selectTable(customEvent.detail.tableName);
};

const closeContextMenu = () => {
  contextMenu.open = false;
};

const openPreviewPopup = async (tableName: string) => {
  closeContextMenu();
  await explorer.selectTable(tableName, true);
  previewDialogOpen.value = true;
};

const closePreviewPopup = () => {
  previewDialogOpen.value = false;
};

const askAiFromContext = async () => {
  const tableName = contextMenu.tableName;
  closeContextMenu();
  await askAiAboutTable(tableName);
};

const askAiAboutTable = async (tableName: string) => {
  const query = new URLSearchParams({
    datasourceId: activeDatasourceId.value || '',
    table: tableName,
    prompt: `Explain the table ${tableName} and suggest useful BI questions.`
  });
  if (fromWorkflow.value) query.set('from', 'workflow');
  await router.push(`/workspace?${query.toString()}`);
};
</script>

<style scoped>
.dataset-workbench {
  position: relative;
  display: grid;
  gap: 10px;
  min-height: 0;
  color: var(--askme-ink);
}

.hero-copy,
.source-select,
.empty-state,
.loading-layout,
.explorer-layout,
.stats-strip,
.workbench-alert {
  animation: rise-in 420ms ease both;
}

.stats-strip small,
.loading-layout,
.explorer-layout {
  position: relative;
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  gap: 12px;
  height: clamp(620px, calc(100vh - 240px), 860px);
  min-height: 620px;
}

.explorer-layout--fullscreen,
.explorer-layout:fullscreen {
  position: fixed;
  inset: 0;
  z-index: 4000;
  width: 100vw;
  height: 100vh;
  min-height: 0;
  padding: 16px;
  overflow: hidden;
  background: var(--askme-bg);
}

.explorer-layout--fullscreen .graph-stage,
.explorer-layout:fullscreen .graph-stage {
  min-height: 0;
  border-radius: 12px;
}

.graph-stage {
  display: flex;
  min-width: 0;
  height: 100%;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--askme-border);
  border-radius: 12px;
  background: var(--askme-panel-gradient);
  box-shadow: var(--askme-shadow);
}

.graph-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 18px 20px;
  border-bottom: 1px solid color-mix(in oklch, var(--primary) 12%, transparent);
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.flow-shell {
  position: relative;
  min-height: 0;
  flex: 1;
}

.schema-flow {
  width: 100%;
  height: 100%;
}

.schema-flow :deep(.vue-flow__edge-path) {
}

.schema-flow :deep(.vue-flow__edge.selected .vue-flow__edge-path) {
  stroke: var(--askme-primary);
}

.schema-flow :deep(.vue-flow__edge-textbg) {
  fill: var(--askme-panel-strong);
  stroke: var(--askme-border);
}

.schema-flow :deep(.vue-flow__edge-text) {
  fill: var(--askme-ink);
  font-weight: 900;
}

.schema-minimap {
  overflow: hidden;
  border: 1px solid color-mix(in oklch, var(--primary) 15%, transparent);
  border-radius: 12px;
  background: var(--askme-panel-strong);
}

.schema-controls {
  overflow: hidden;
  border: 1px solid color-mix(in oklch, var(--primary) 14%, transparent);
  border-radius: 12px;
  background: var(--askme-panel-strong);
}

.schema-controls :deep(svg) {
  fill: none;
}

.schema-controls :deep(button) {
  color: var(--askme-ink);
  border-bottom-color: var(--askme-border);
  background: var(--askme-panel-strong);
}

.no-relations-alert {
  position: absolute;
  right: 20px;
  top: 20px;
  z-index: 6;
  max-width: 470px;
  border: 1px solid var(--askme-border);
  backdrop-filter: blur(18px);
}

.node-context-menu {
  position: absolute;
  z-index: 5000;
  width: 286px;
  padding: 10px;
  color: var(--askme-ink);
  border: 1px solid var(--askme-border-strong);
  border-radius: 12px;
  background: var(--askme-panel-gradient);
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.34), var(--askme-glow);
  backdrop-filter: blur(22px);
}

.node-context-menu p {
  margin: 0 0 8px;
  padding: 8px 10px;
  overflow: hidden;
  color: var(--askme-muted);
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.08em;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
}

.node-context-menu button {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 9px;
  padding: 11px 12px;
  color: var(--askme-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 800;
  text-align: left;
  border: 0;
  border-radius: 12px;
  background: transparent;
  cursor: pointer;
  transition: background 160ms ease, transform 160ms ease;
}

.node-context-menu button:hover {
  background: var(--askme-hover-surface);
  transform: translateX(2px);
}

.preview-floating-window {
  position: absolute;
  right: 22px;
  bottom: 22px;
  z-index: 7000;
  display: flex;
  width: min(1120px, calc(100% - 44px));
  height: min(620px, calc(100% - 44px));
  min-height: 420px;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  overflow: hidden;
  border: 1px solid var(--askme-border);
  border-radius: 12px;
  background: var(--askme-panel-gradient);
  box-shadow: 0 30px 90px rgba(0, 0, 0, 0.36), var(--askme-shadow);
  backdrop-filter: blur(24px);
}

.explorer-layout--fullscreen .preview-floating-window,
.explorer-layout:fullscreen .preview-floating-window {
  width: min(1320px, calc(100% - 48px));
  height: min(760px, calc(100% - 48px));
}

.preview-floating-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 38px;
}

.preview-floating-title {
  display: inline-flex;
  min-width: 180px;
  max-width: 280px;
  align-items: center;
  gap: 8px;
  color: var(--askme-ink);
}

.preview-floating-title strong {
  overflow: hidden;
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-tags {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-wrap: nowrap;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 1px;
}

.preview-tag {
  max-width: 230px;
  flex: 0 0 auto;
  border: 1px solid color-mix(in oklch, var(--primary) 12%, transparent) !important;
  background: color-mix(in oklch, var(--primary) 8%, transparent) !important;
}

.preview-floating-grid {
  min-height: 0;
  flex: 1;
}

@keyframes rise-in {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 1440px) {
  .loading-layout,
  .explorer-layout {
    grid-template-columns: 310px minmax(0, 1fr);
  }
}

@media (max-width: 1180px) {
  .loading-layout,
  .explorer-layout {
    grid-template-columns: 1fr;
  }

  .hero-panel {
    max-height: none;
    flex-wrap: wrap;
  }

  .hero-controls {
    width: 100%;
  }

  .stats-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .graph-stage {
    min-height: 680px;
  }

  .loading-layout,
  .explorer-layout {
    height: auto;
  }

  .explorer-layout--fullscreen,
  .explorer-layout:fullscreen {
    grid-template-columns: 1fr;
    height: 100vh;
    overflow: auto;
  }

  .explorer-layout--fullscreen .graph-stage,
  .explorer-layout:fullscreen .graph-stage {
    min-height: 680px;
  }

  .preview-floating-window {
    position: fixed;
    right: 16px;
    bottom: 16px;
    width: calc(100vw - 32px);
    height: min(74vh, 720px);
  }

  .preview-floating-bar {
    align-items: flex-start;
    flex-wrap: wrap;
  }

  .preview-tags {
    order: 3;
    flex-basis: 100%;
  }
}

@media (max-width: 720px) {
  .dataset-workbench {
    gap: 14px;
  }

  .hero-panel,
  .graph-toolbar {
    padding: 12px;
  }

  .graph-toolbar,
  .toolbar-actions {
    align-items: stretch;
    flex-direction: column;
  }

  .graph-search,
  .toolbar-actions {
    width: 100%;
  }

  .stats-strip {
    grid-template-columns: 1fr;
  }
}
</style>
