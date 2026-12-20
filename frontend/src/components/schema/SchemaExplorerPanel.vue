<template>
  <aside class="flex min-h-0 flex-col gap-3 overflow-hidden rounded-xl border bg-card p-4" aria-label="Tables du schéma">
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-sm font-semibold">Tables</h2>
      <Badge variant="secondary">{{ tables.length }}</Badge>
    </div>

    <div class="relative">
      <Search class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        :model-value="searchTerm"
        class="pl-8"
        placeholder="Tables, colonnes, PK/FK…"
        aria-label="Rechercher des tables ou des colonnes"
        @update:model-value="emit('update:searchTerm', String($event || ''))"
      />
    </div>

    <ul class="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
      <li v-for="table in tables" :key="table.name" class="schema-table rounded-lg" :class="table.name === selectedTableName && 'bg-accent'">
        <div class="flex items-center gap-1">
          <button
            type="button"
            class="flex min-w-0 flex-1 items-center gap-2.5 rounded-md p-2 text-left hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            :aria-current="table.name === selectedTableName ? 'true' : undefined"
            @click="emit('select-table', table.name)"
          >
            <span
              :class="[
                'flex size-8 shrink-0 items-center justify-center rounded-md border',
                table.type === 'fact' ? 'bg-primary/10 text-primary' : 'text-muted-foreground'
              ]"
            >
              <ChartColumn v-if="table.type === 'fact'" class="size-4" /><Table2 v-else class="size-4" />
            </span>
            <span class="min-w-0 flex-1">
              <strong class="block truncate text-sm font-medium">{{ table.name }}</strong>
              <span class="block text-xs text-muted-foreground">{{ table.columns.length }} colonnes · {{ table.type === 'fact' ? 'faits' : 'dimension' }}</span>
            </span>
          </button>
          <button
            type="button"
            class="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            :aria-expanded="isExpanded(table.name)"
            :aria-label="`Colonnes de ${table.name}`"
            @click="emit('toggle-table', table.name)"
          >
            <ChevronDown :class="['size-4 transition-transform', isExpanded(table.name) && 'rotate-180']" />
          </button>
        </div>

        <Transition name="expand">
          <ul v-if="isExpanded(table.name)" class="mx-2 mb-2 divide-y rounded-md border text-xs">
            <li v-for="column in table.columns" :key="`${table.name}.${column.name}`" class="flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5">
              <span class="font-medium">{{ column.name }}</span>
              <span class="text-muted-foreground">{{ column.type }}</span>
              <span class="ml-auto flex gap-1">
                <Badge v-if="column.isPrimaryKey" class="px-1.5 text-[10px]">PK</Badge>
                <Badge v-if="column.isForeignKey" variant="secondary" class="px-1.5 text-[10px]">FK</Badge>
                <Badge v-if="column.semanticType" variant="outline" class="px-1.5 text-[10px]">{{ column.semanticType }}</Badge>
                <Badge v-if="!column.nullable" variant="outline" class="px-1.5 text-[10px]">requis</Badge>
              </span>
            </li>
          </ul>
        </Transition>
      </li>
    </ul>
  </aside>
</template>

<script setup lang="ts">
import { ChartColumn, ChevronDown, Search, Table2 } from '@lucide/vue';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import type { ExplorerTable } from '../../services/dataset/datasetExplorer.service';

const props = defineProps<{
  tables: ExplorerTable[];
  selectedTableName: string;
  expandedTables: string[];
  searchTerm: string;
}>();

const emit = defineEmits<{
  'update:searchTerm': [value: string];
  'select-table': [tableName: string];
  'toggle-table': [tableName: string];
}>();

const isExpanded = (tableName: string) => props.expandedTables.includes(tableName);
</script>
