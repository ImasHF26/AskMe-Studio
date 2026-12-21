<template>
  <aside class="preview-panel" :class="{ 'preview-panel--compact': compact }">
    <div v-if="!compact" class="preview-heading">
      <div>
        <p class="eyebrow">Data Preview</p>
        <h2>{{ table?.name || 'Select a table' }}</h2>
      </div>
      <Button v-if="table" variant="secondary" size="sm" @click="emit('ask-ai', table.name)"><Sparkles /> Demander à l'IA</Button>
    </div>

    <div v-if="table && !compact" class="metadata-grid">
      <div>
        <small>Columns</small>
        <strong>{{ table.columns.length }}</strong>
      </div>
      <div>
        <small>Primary key</small>
        <strong>{{ primaryKey || 'None' }}</strong>
      </div>
      <div>
        <small>Foreign keys</small>
        <strong>{{ foreignKeyCount }}</strong>
      </div>
      <div>
        <small>Rows</small>
        <strong>{{ preview?.metadata.rowCount ?? table.rowCount ?? 'N/A' }}</strong>
      </div>
    </div>

    <div v-if="!table" class="empty-preview">
      <TableProperties class="size-10" />
      <h3>Aucune table sélectionnée</h3>
      <p>Choisissez une table dans la liste ou dans le graphe pour voir ses lignes.</p>
    </div>

    <div v-else class="grid-shell ag-theme-quartz" :class="{ 'dark-grid': isDark }">
      <AgGridVue
        class="ag-grid"
        :column-defs="columnDefs"
        :row-data="preview?.rows || []"
        :default-col-def="defaultColDef"
        :animate-rows="true"
        :suppress-cell-focus="true"
        :loading="loading"
        overlay-loading-template="<span class='ag-overlay-loading-center'>Loading preview...</span>"
        overlay-no-rows-template="<span class='ag-overlay-loading-center'>No preview rows available</span>"
      />
    </div>
  </aside>
</template>

<script setup lang="ts">
import { Sparkles, TableProperties } from '@lucide/vue';
import { Button } from '@/components/ui/button';
import { themeMode } from '@/composables/useAppTheme';
import { computed } from 'vue';
import { AgGridVue } from 'ag-grid-vue3';
import type { ColDef } from 'ag-grid-community';
import 'ag-grid-community/styles/ag-grid.css';
import 'ag-grid-community/styles/ag-theme-quartz.css';
import type { ExplorerPreviewResponse, ExplorerTable } from '../../services/dataset/datasetExplorer.service';

const props = defineProps<{
  table: ExplorerTable | null;
  preview: ExplorerPreviewResponse | null;
  loading: boolean;
  compact?: boolean;
}>();

const emit = defineEmits<{
  'ask-ai': [tableName: string];
}>();


const primaryKey = computed(() => props.table?.columns.find((column) => column.isPrimaryKey)?.name || '');
const foreignKeyCount = computed(() => props.table?.columns.filter((column) => column.isForeignKey).length || 0);
const isDark = computed(() => themeMode.value === 'dark');

const columnDefs = computed<ColDef[]>(() => {
  const columns = props.preview?.columns?.length ? props.preview.columns : props.table?.columns.map((column) => column.name) || [];
  return columns.map((field) => ({
    field,
    headerName: field,
    sortable: true,
    filter: true,
    resizable: true,
    minWidth: 130,
    valueFormatter: ({ value }) => {
      if (value === null || value === undefined) return '';
      if (typeof value === 'object') return JSON.stringify(value);
      return String(value);
    }
  }));
});

const defaultColDef: ColDef = {
  flex: 1,
  minWidth: 120,
  sortable: true,
  filter: true,
  resizable: true
};
</script>

<style scoped>
.preview-panel {
  display: flex;
  min-width: 0;
  height: 100%;
  flex-direction: column;
  gap: 16px;
  padding: 20px;
  border: 1px solid var(--askme-border);
  border-radius: 30px;
  background: var(--askme-panel-gradient);
  box-shadow: var(--askme-shadow);
  backdrop-filter: blur(22px);
}

.preview-panel--compact {
  gap: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  backdrop-filter: none;
}

.preview-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.eyebrow {
  margin: 0 0 5px;
  color: var(--askme-primary);
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}

h2,
h3,
p {
  margin: 0;
}

h2 {
  font-size: 23px;
  letter-spacing: -0.04em;
}

.ask-button {
  color: var(--askme-ink) !important;
  border: 1px solid var(--askme-border) !important;
  background: color-mix(in oklch, var(--primary) 10%, transparent) !important;
}

.metadata-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.metadata-grid > div {
  min-width: 0;
  padding: 12px;
  border: 1px solid color-mix(in oklch, var(--primary) 12%, transparent);
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.045);
}

.metadata-grid small,
.metadata-grid strong {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.metadata-grid small {
  color: var(--askme-muted);
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.metadata-grid strong {
  margin-top: 5px;
  color: var(--askme-ink);
  font-size: 15px;
}

.grid-shell {
  --ag-background-color: rgba(255, 255, 255, 0.72);
  --ag-border-color: rgba(15, 23, 42, 0.1);
  --ag-foreground-color: var(--askme-ink);
  --ag-header-background-color: color-mix(in oklch, var(--primary) 10%, transparent);
  --ag-odd-row-background-color: rgba(15, 23, 42, 0.025);
  --ag-row-hover-color: color-mix(in oklch, var(--primary) 8%, transparent);
  min-height: 360px;
  flex: 1;
  overflow: hidden;
  border: 1px solid color-mix(in oklch, var(--primary) 13%, transparent);
  border-radius: 22px;
}

.preview-panel--compact .grid-shell {
  min-height: 0;
  border-radius: 18px;
}

.grid-shell.dark-grid {
  --ag-background-color: rgba(3, 7, 13, 0.42);
  --ag-border-color: color-mix(in oklch, var(--primary) 10%, transparent);
  --ag-foreground-color: var(--askme-ink);
  --ag-header-background-color: color-mix(in oklch, var(--primary) 8%, transparent);
  --ag-odd-row-background-color: rgba(255, 255, 255, 0.025);
  --ag-row-hover-color: color-mix(in oklch, var(--primary) 8%, transparent);
}

.ag-grid {
  width: 100%;
  height: 100%;
}

.grid-shell :deep(.ag-root-wrapper) {
  border: 0;
  background: transparent;
}

.grid-shell :deep(.ag-header) {
  border-color: color-mix(in oklch, var(--primary) 12%, transparent);
  background: color-mix(in oklch, var(--primary) 7%, transparent);
}

.grid-shell :deep(.ag-row) {
  border-color: color-mix(in oklch, var(--primary) 8%, transparent);
}

.empty-preview {
  display: grid;
  flex: 1;
  place-content: center;
  gap: 10px;
  color: var(--askme-muted);
  text-align: center;
}

.empty-preview svg {
  justify-self: center;
  color: var(--askme-primary);
}

.empty-preview h3 {
  color: var(--askme-ink);
}

@media (max-width: 1180px) {
  .preview-panel {
    min-height: 520px;
  }
}
</style>
