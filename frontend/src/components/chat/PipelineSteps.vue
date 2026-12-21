<template>
  <div v-if="!live" class="grid gap-4">
    <section v-for="group in groups" :key="group.title">
      <h4 class="mb-1.5 flex items-baseline justify-between text-xs font-semibold text-muted-foreground">
        <span>{{ group.title }}</span>
        <span class="tabular-nums">{{ group.total }} ms</span>
      </h4>
      <ol class="grid gap-1 text-sm">
        <li v-for="(step, index) in group.steps" :key="`${step.node}-${index}`" :class="['flex items-center gap-2', step.graph === 'llm_plan' && 'pl-6']">
          <CircleCheck class="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span class="text-foreground">{{ stepLabel(step) }}</span>
          <span class="ml-auto text-xs tabular-nums text-muted-foreground">{{ step.durationMs }} ms</span>
        </li>
      </ol>
    </section>
  </div>
  <ol v-else class="grid gap-1 text-sm" aria-live="polite">
    <li v-for="(step, index) in steps" :key="`${step.graph}-${step.node}-${index}`" class="flex items-center gap-2">
      <CircleCheck class="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span class="text-foreground">{{ stepLabel(step) }}</span>
      <span class="ml-auto text-xs tabular-nums text-muted-foreground">{{ step.durationMs }} ms</span>
    </li>
    <li class="flex items-center gap-2 text-muted-foreground">
      <LoaderCircle class="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      <span>{{ steps.length ? 'Étape suivante…' : 'Démarrage du pipeline…' }}</span>
    </li>
  </ol>
</template>

<script setup lang="ts">
import { CircleCheck, LoaderCircle } from '@lucide/vue';
import { computed } from 'vue';
import type { PipelineStep } from '@/services/api/client';

const props = defineProps<{ steps: PipelineStep[]; live?: boolean }>();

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

/** Deux requêtes se suivent (génération, exécution) ; les étapes du modèle sont le détail de la planification. */
const groups = computed(() => {
  const detail = props.steps.filter((step) => step.graph === 'llm_plan');
  const main = props.steps.filter((step) => step.graph !== 'llm_plan' && step.graph !== 'execute');
  const plan = main.findIndex((step) => step.node === 'plan') + 1 || main.length;
  const total = (steps: PipelineStep[]) => steps.reduce((sum, step) => sum + step.durationMs, 0);
  const execution = props.steps.filter((step) => step.graph === 'execute');
  return [
    { title: 'Préparation de la requête', steps: [...main.slice(0, plan), ...detail, ...main.slice(plan)], total: total(main) },
    { title: 'Exécution et réponse', steps: execution, total: total(execution) }
  ].filter((group) => group.steps.length);
});
</script>
