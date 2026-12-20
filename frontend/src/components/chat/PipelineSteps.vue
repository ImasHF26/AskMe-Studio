<template>
  <ol class="grid gap-1 text-sm" :aria-live="live ? 'polite' : undefined">
    <li v-for="(step, index) in steps" :key="`${step.graph}-${step.node}-${index}`" class="flex items-center gap-2">
      <CircleCheck class="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span class="text-foreground">{{ stepLabel(step) }}</span>
      <span class="ml-auto text-xs tabular-nums text-muted-foreground">{{ step.durationMs }} ms</span>
    </li>
    <li v-if="live" class="flex items-center gap-2 text-muted-foreground">
      <LoaderCircle class="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      <span>{{ steps.length ? 'Étape suivante…' : 'Démarrage du pipeline…' }}</span>
    </li>
  </ol>
</template>

<script setup lang="ts">
import { CircleCheck, LoaderCircle } from '@lucide/vue';
import type { PipelineStep } from '@/services/api/client';

defineProps<{ steps: PipelineStep[]; live?: boolean }>();

// Noms des nœuds des graphes generate / llm_plan / execute (backend copilot/pipeline).
const LABELS: Record<string, string> = {
  context: 'Contexte de la conversation',
  classify: 'Intention de la question',
  retrieve: 'Recherche dans la couche sémantique',
  plan: 'Planification de la requête',
  validate: 'Validation du SQL',
  finalize: 'Mise en forme',
  init: 'Préparation du modèle',
  generate: 'Génération par le modèle',
  check: 'Contrôle du SQL proposé',
  next_provider: 'Passage au fournisseur suivant',
  guard: 'Contrôles de sécurité',
  authorize: 'Droits sur la source',
  run: 'Exécution sur la source',
  forecast: 'Prévision',
  narrate: 'Rédaction de la réponse',
  persist: 'Enregistrement'
};

const stepLabel = (step: PipelineStep) => LABELS[step.node] ?? step.node;
</script>
