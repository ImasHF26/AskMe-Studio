<template>
  <div class="space-y-6">
    <div class="relative max-w-sm">
      <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input v-model="query" class="pl-9" placeholder="Rechercher une source…" aria-label="Rechercher un type de source" />
    </div>

    <section v-for="group in groups" :key="group.key" :aria-labelledby="`group-${group.key}`">
      <h3 :id="`group-${group.key}`" class="mb-3 text-sm font-medium text-muted-foreground">{{ group.label }}</h3>
      <div class="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
        <button
          v-for="engine in group.items"
          :key="engine.id"
          type="button"
          :aria-pressed="modelValue === engine.id"
          :class="
            cn(
              'group/card relative flex flex-col items-start gap-3 rounded-xl border bg-card p-4 text-left transition-colors',
              'hover:border-primary/60 hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
              modelValue === engine.id && 'border-primary ring-1 ring-primary'
            )
          "
          @click="emit('update:modelValue', engine.id)"
        >
          <EngineLogo :engine="engine.id" />
          <span class="text-sm leading-tight font-medium">{{ engine.label }}</span>
          <span class="flex flex-wrap gap-1">
            <Badge v-if="engine.mode === 'profiling'" variant="outline" class="text-[11px]">Profilage seul</Badge>
            <Badge v-if="engine.verified === false" variant="outline" class="text-[11px]">Non vérifié</Badge>
            <Badge v-if="engine.mode === 'import'" variant="outline" class="text-[11px]">CSV · XLSX</Badge>
          </span>
        </button>
      </div>
    </section>

    <p v-if="!groups.length" class="text-sm text-muted-foreground">Aucun type de source ne correspond à « {{ query }} ».</p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Search } from '@lucide/vue';
import EngineLogo from './EngineLogo.vue';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { EngineDescriptor } from '@/types';

const props = defineProps<{ engines: EngineDescriptor[]; modelValue?: string }>();
const emit = defineEmits<{ 'update:modelValue': [id: string] }>();

const query = ref('');

const GROUPS: Array<{ key: string; label: string; test: (engine: EngineDescriptor) => boolean }> = [
  { key: 'databases', label: 'Bases de données', test: (e) => e.family === 'relational' && !e.engine },
  { key: 'postgres', label: 'PostgreSQL managé et compatibles', test: (e) => e.engine === 'postgresql' },
  { key: 'warehouse', label: 'Entrepôts et analytique', test: (e) => e.family === 'warehouse' },
  { key: 'nosql', label: 'NoSQL', test: (e) => e.family === 'nosql' },
  { key: 'file', label: 'Fichiers', test: (e) => e.family === 'file' }
];

const groups = computed(() => {
  const needle = query.value.trim().toLowerCase();
  const visible = props.engines.filter((engine) => !needle || engine.label.toLowerCase().includes(needle) || engine.id.includes(needle));
  return GROUPS.map((group) => ({ ...group, items: visible.filter(group.test) })).filter((group) => group.items.length);
});
</script>
