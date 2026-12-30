<template>
  <div class="grid w-full max-w-2xl gap-4 text-left">
    <section
      v-if="source"
      class="flex flex-wrap items-center gap-3 rounded-xl border bg-card/60 px-4 py-3"
      aria-labelledby="welcome-source-title"
    >
      <EngineLogo :engine="source.type" />
      <div class="min-w-0 flex-1">
        <p id="welcome-source-title" class="truncate text-sm font-semibold text-foreground">{{ source.name }}</p>
        <p v-if="loading" class="text-xs text-muted-foreground">Lecture de la couche sémantique…</p>
        <p v-else-if="stats && stats.tables" class="text-xs text-muted-foreground">
          {{ plural(stats.tables, 'table') }} · {{ plural(stats.kpis, 'KPI') }} · {{ plural(stats.synonyms, 'synonyme') }} ·
          {{ plural(stats.relationships, 'relation') }}
        </p>
        <p v-else class="text-xs text-muted-foreground">Pas encore de couche sémantique : l'IA ne connaît pas encore cette source.</p>
      </div>
      <Button as-child variant="outline" size="sm">
        <RouterLink :to="`/semantic/${source.id}`">
          <Layers aria-hidden="true" />{{ stats && stats.tables ? 'Voir la couche' : 'Créer la couche' }}
        </RouterLink>
      </Button>
    </section>

    <section v-if="sessions.length || pinned.length" aria-labelledby="welcome-resume-title" class="grid gap-2">
      <div class="flex items-center justify-between gap-2">
        <h3 id="welcome-resume-title" class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reprendre</h3>
        <button
          v-if="totalSessions > sessions.length"
          type="button"
          class="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          @click="emit('all-sessions')"
        >
          Toutes mes conversations ({{ totalSessions }})
        </button>
      </div>
      <ul class="grid gap-2 sm:grid-cols-3">
        <li v-for="session in sessions" :key="session.id">
          <button
            type="button"
            class="flex h-full w-full items-start gap-2 rounded-lg border bg-card/40 p-3 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
            @click="emit('resume', session.id)"
          >
            <MessageSquare class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span class="min-w-0">
              <span class="line-clamp-2 font-medium text-foreground">{{ session.title }}</span>
              <span class="text-xs text-muted-foreground">{{ plural(session.messageCount, 'message') }}</span>
            </span>
          </button>
        </li>
        <li v-for="widget in pinned" :key="widget.id">
          <RouterLink
            :to="`/dashboards/${pinnedBoardId}/view`"
            class="flex h-full items-start gap-2 rounded-lg border bg-card/40 p-3 text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Pin class="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span class="min-w-0">
              <span class="line-clamp-2 font-medium text-foreground">{{ widget.title }}</span>
              <span class="text-xs text-muted-foreground">Graphique épinglé</span>
            </span>
          </RouterLink>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { RouterLink } from 'vue-router';
import { Layers, MessageSquare, Pin } from '@lucide/vue';
import EngineLogo from '@/components/datasources/EngineLogo.vue';
import { Button } from '@/components/ui/button';
import type { ChatSessionSummary, Datasource } from '@/types';
import type { layerStats } from '@/lib/welcome';

defineProps<{
  source?: Datasource;
  stats: ReturnType<typeof layerStats> | null;
  loading: boolean;
  sessions: ChatSessionSummary[];
  totalSessions: number;
  pinned: Array<{ id: string; title: string }>;
  pinnedBoardId?: string;
}>();
const emit = defineEmits<{ resume: [sessionId: string]; 'all-sessions': [] }>();

const plural = (n: number, word: string) => `${n} ${word}${n > 1 && word !== 'KPI' ? 's' : ''}`;
</script>
