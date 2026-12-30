<template>
  <div v-if="relationships.length" class="grid gap-4">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-muted-foreground">
        {{ relationships.length }} relation{{ relationships.length > 1 ? 's' : '' }} entre {{ graph.nodes.length }} tables
      </p>
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par table">
        <Button size="sm" :variant="selected ? 'ghost' : 'secondary'" :aria-pressed="!selected" @click="selected = ''">Toutes</Button>
        <Button
          v-for="node in graph.nodes"
          :key="node.id"
          size="sm"
          :variant="selected === node.id ? 'secondary' : 'ghost'"
          :aria-pressed="selected === node.id"
          @click="toggle(node.id)"
        >
          {{ node.label }}
        </Button>
      </div>
    </div>

    <div class="relations-flow h-72 overflow-hidden rounded-xl border bg-card/40" aria-hidden="true">
      <VueFlow
        :nodes="flowNodes"
        :edges="flowEdges"
        :nodes-connectable="false"
        :min-zoom="0.3"
        :max-zoom="1.5"
        fit-view-on-init
        @node-click="(event) => toggle(event.node.id)"
      >
        <Background :gap="24" :size="1" />
      </VueFlow>
    </div>

    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>De</TableHead>
          <TableHead class="w-8"><span class="sr-only">vers</span></TableHead>
          <TableHead>Vers</TableHead>
          <TableHead>Cardinalité</TableHead>
          <TableHead>Jointure</TableHead>
          <TableHead class="text-right">Confiance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow v-for="rel in shown" :key="key(rel)">
          <TableCell>
            <span class="font-medium">{{ label(rel.fromTableTechnicalName) }}</span>
            <code class="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">{{ rel.fromColumnTechnicalName }}</code>
          </TableCell>
          <TableCell><ArrowRight class="size-4 text-muted-foreground" aria-hidden="true" /></TableCell>
          <TableCell>
            <span class="font-medium">{{ label(rel.toTableTechnicalName) }}</span>
            <code class="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">{{ rel.toColumnTechnicalName }}</code>
          </TableCell>
          <TableCell class="text-muted-foreground">{{ cardinalityLabel(rel.cardinality) }}</TableCell>
          <TableCell><Badge variant="outline">{{ rel.joinType === 'left' ? 'LEFT JOIN' : 'INNER JOIN' }}</Badge></TableCell>
          <TableCell class="text-right tabular-nums" :class="rel.confidence < 0.7 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'">
            {{ Math.round(rel.confidence * 100) }} %
          </TableCell>
        </TableRow>
      </TableBody>
    </Table>
  </div>
  <p v-else class="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{{ emptyText }}</p>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { VueFlow } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { ArrowRight } from '@lucide/vue';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cardinalityLabel, relationGraph, relationsOf } from '@/lib/relations';
import type { SemanticRelationship } from '@/types';

const props = defineProps<{
  tables: Array<{ technicalName: string; businessName: string }>;
  relationships: SemanticRelationship[];
  emptyText: string;
}>();

const selected = ref('');
const toggle = (id: string) => (selected.value = selected.value === id ? '' : id);

const graph = computed(() => relationGraph(props.tables, props.relationships));
const shown = computed(() => relationsOf(props.relationships, selected.value));
// Le schéma est un aperçu : la liste en dessous porte la même information pour le clavier et les lecteurs d'écran.
const flowNodes = computed(() =>
  graph.value.nodes.map((n) => ({ ...n, class: selected.value === n.id ? 'is-selected' : '', data: {} }))
);
const flowEdges = computed(() =>
  graph.value.edges.map((e) => ({
    ...e,
    animated: !!selected.value && (e.source === selected.value || e.target === selected.value),
    labelBgPadding: [6, 3] as [number, number],
    labelBgBorderRadius: 4
  }))
);

const label = (id: string) => graph.value.nodes.find((n) => n.id === id)?.label || id;
const key = (r: SemanticRelationship) =>
  [r.fromTableTechnicalName, r.fromColumnTechnicalName, r.toTableTechnicalName, r.toColumnTechnicalName].join('::');
</script>

<style scoped>
.relations-flow :deep(.vue-flow__node) {
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--card);
  color: var(--foreground);
  font-size: 0.8rem;
  font-weight: 600;
  width: auto;
  padding: 0.5rem 0.75rem;
}
.relations-flow :deep(.vue-flow__node.is-selected) {
  border-color: var(--primary);
  box-shadow: 0 0 0 2px color-mix(in oklch, var(--primary) 35%, transparent);
}
.relations-flow :deep(.vue-flow__edge-path) {
  stroke: var(--muted-foreground);
}
.relations-flow :deep(.vue-flow__edge-text) {
  fill: var(--muted-foreground);
  font-size: 0.7rem;
}
.relations-flow :deep(.vue-flow__edge-textbg) {
  fill: var(--background);
}
@media (prefers-reduced-motion: reduce) {
  .relations-flow :deep(.vue-flow__edge.animated path) {
    animation: none;
  }
}
</style>
