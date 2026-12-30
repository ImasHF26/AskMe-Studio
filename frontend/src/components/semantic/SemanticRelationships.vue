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

    <div class="relations-flow relative h-80 overflow-hidden rounded-xl border bg-card/40">
      <Button
        size="sm"
        variant="outline"
        class="absolute top-3 right-3 z-10 bg-background/90 backdrop-blur"
        @click="expanded = true"
      >
        <Maximize2 class="size-4" aria-hidden="true" />
        Agrandir
      </Button>
      <!-- Aperçu : la liste en dessous porte la même information pour le clavier et les lecteurs d'écran. -->
      <div class="h-full" aria-hidden="true">
        <VueFlow id="relations-inline" v-bind="flowProps" @node-click="(event) => toggle(event.node.id)">
          <template #node-table="{ data, id }">
            <template v-for="side in SIDES" :key="side">
              <Handle :id="`t-${side}`" type="target" :position="side" class="side-handle" />
              <Handle :id="`s-${side}`" type="source" :position="side" class="side-handle" />
            </template>
            <span>{{ data.label }}</span>
            <span v-if="degree(id) > 1" class="node-degree">{{ degree(id) }}</span>
          </template>
          <Background :gap="24" :size="1" />
        </VueFlow>
      </div>
    </div>

    <Dialog v-model:open="expanded">
      <DialogContent class="flex h-[88vh] flex-col gap-3 sm:max-w-[min(96vw,1400px)]">
        <DialogHeader>
          <DialogTitle>Schéma des relations</DialogTitle>
          <DialogDescription>
            {{ relationships.length }} relation{{ relationships.length > 1 ? 's' : '' }} entre {{ graph.nodes.length }} tables.
            Cliquez une table pour mettre ses liens en avant, faites glisser pour réorganiser.
          </DialogDescription>
        </DialogHeader>
        <div class="relations-flow min-h-0 flex-1 overflow-hidden rounded-xl border bg-card/40">
          <VueFlow id="relations-full" v-bind="flowProps" :max-zoom="2.5" @node-click="(event) => toggle(event.node.id)">
            <template #node-table="{ data, id }">
              <template v-for="side in SIDES" :key="side">
                <Handle :id="`t-${side}`" type="target" :position="side" class="side-handle" />
                <Handle :id="`s-${side}`" type="source" :position="side" class="side-handle" />
              </template>
              <span>{{ data.label }}</span>
              <span v-if="degree(id) > 1" class="node-degree">{{ degree(id) }}</span>
            </template>
            <Background :gap="24" :size="1" />
            <Controls :show-interactive="false" position="bottom-left" />
            <MiniMap pannable zoomable position="bottom-right" />
          </VueFlow>
        </div>
      </DialogContent>
    </Dialog>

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
import { Handle, Position, VueFlow } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import { MiniMap } from '@vue-flow/minimap';
import { ArrowRight, Maximize2 } from '@lucide/vue';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import '@vue-flow/controls/dist/style.css';
import '@vue-flow/minimap/dist/style.css';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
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

const SIDES = [Position.Top, Position.Right, Position.Bottom, Position.Left];
const selected = ref('');
const expanded = ref(false);
const toggle = (id: string) => (selected.value = selected.value === id ? '' : id);

const graph = computed(() => relationGraph(props.tables, props.relationships));
const shown = computed(() => relationsOf(props.relationships, selected.value));
const degree = (id: string) => graph.value.edges.filter((e) => e.source === id || e.target === id).length;
const linked = (id: string) =>
  !selected.value || id === selected.value || graph.value.edges.some((e) =>
    (e.source === selected.value && e.target === id) || (e.target === selected.value && e.source === id));

const flowNodes = computed(() =>
  graph.value.nodes.map((n) => ({
    id: n.id,
    type: 'table',
    position: n.position,
    data: { label: n.label },
    class: [selected.value === n.id && 'is-selected', !linked(n.id) && 'is-dimmed'].filter(Boolean).join(' ')
  }))
);
const flowEdges = computed(() =>
  graph.value.edges.map((e) => {
    const active = !!selected.value && (e.source === selected.value || e.target === selected.value);
    return {
      ...e,
      type: 'smoothstep',
      animated: active,
      class: active ? 'is-active' : selected.value ? 'is-dimmed' : '',
      labelBgPadding: [6, 3] as [number, number],
      labelBgBorderRadius: 4
    };
  })
);
const flowProps = computed(() => ({
  nodes: flowNodes.value,
  edges: flowEdges.value,
  nodesConnectable: false,
  minZoom: 0.3,
  maxZoom: 1.5,
  fitViewOnInit: true
}));

const label = (id: string) => graph.value.nodes.find((n) => n.id === id)?.label || id;
const key = (r: SemanticRelationship) =>
  [r.fromTableTechnicalName, r.fromColumnTechnicalName, r.toTableTechnicalName, r.toColumnTechnicalName].join('::');
</script>

<style scoped>
.relations-flow :deep(.vue-flow__node) {
  display: flex;
  width: max-content;
  max-width: 16rem;
  align-items: center;
  gap: 0.4rem;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
  background: var(--card);
  color: var(--foreground);
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.5rem 0.75rem;
  box-shadow: 0 1px 2px color-mix(in oklch, var(--foreground) 8%, transparent);
  transition: opacity 0.2s, border-color 0.2s;
  cursor: pointer;
}
.relations-flow :deep(.vue-flow__node.is-selected) {
  border-color: var(--primary);
  box-shadow: 0 0 0 3px color-mix(in oklch, var(--primary) 30%, transparent);
}
.relations-flow :deep(.vue-flow__node.is-dimmed),
.relations-flow :deep(.vue-flow__edge.is-dimmed) {
  opacity: 0.3;
}
.relations-flow :deep(.side-handle) {
  opacity: 0;
  pointer-events: none;
}
.relations-flow .node-degree {
  border-radius: 999px;
  background: var(--muted);
  color: var(--muted-foreground);
  font-size: 0.65rem;
  padding: 0 0.4rem;
}
.relations-flow :deep(.vue-flow__edge-path) {
  stroke: var(--muted-foreground);
  stroke-width: 1.25;
}
.relations-flow :deep(.vue-flow__edge.is-active .vue-flow__edge-path) {
  stroke: var(--primary);
  stroke-width: 2;
}
.relations-flow :deep(.vue-flow__edge-text) {
  fill: var(--muted-foreground);
  font-size: 0.7rem;
}
.relations-flow :deep(.vue-flow__edge-textbg) {
  fill: var(--background);
}
.relations-flow :deep(.vue-flow__minimap) {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 0.5rem;
}
@media (prefers-reduced-motion: reduce) {
  .relations-flow :deep(.vue-flow__edge.animated path) {
    animation: none;
  }
}
</style>
