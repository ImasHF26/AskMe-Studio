<template>
  <div class="mx-auto max-w-6xl space-y-6">
    <div class="space-y-1">
      <h2 class="text-2xl font-semibold tracking-tight">Sources de données</h2>
      <p class="text-sm text-muted-foreground">
        Connectez une source, explorez ses tables, générez la couche sémantique, puis posez vos questions.
      </p>
    </div>

    <nav aria-label="Étapes du parcours">
      <ol class="flex gap-1 overflow-x-auto rounded-xl border bg-card p-1">
        <li v-for="(step, index) in steps" :key="step.key" class="min-w-36 flex-1">
          <button
            type="button"
            :disabled="step.locked"
            :aria-current="activeStep === step.key ? 'step' : undefined"
            :class="[
              'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors',
              'focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
              activeStep === step.key ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'
            ]"
            @click="selectStep(step.key)"
          >
            <span
              :class="[
                'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium',
                step.done ? 'border-primary bg-primary text-primary-foreground' : activeStep === step.key ? 'border-primary text-primary' : ''
              ]"
            >
              <Check v-if="step.done" class="size-3.5" />
              <template v-else>{{ index + 1 }}</template>
            </span>
            <span class="min-w-0">
              <span class="block truncate text-sm font-medium">{{ step.label }}</span>
              <span class="block truncate text-xs text-muted-foreground">{{ step.caption }}</span>
            </span>
          </button>
        </li>
      </ol>
    </nav>

    <section class="rounded-xl border bg-card p-5 sm:p-6">
      <DataSourceManager v-if="activeStep === 'connect'" @created="handleCreated" @selected="handleSelected" @tested="handleTested" />

      <div v-else class="space-y-5">
        <div class="flex items-start gap-3">
          <span class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <component :is="activeStepMeta.icon" class="size-5" />
          </span>
          <div>
            <p class="text-xs text-muted-foreground">Étape {{ activeStepIndex + 1 }} sur {{ steps.length }}</p>
            <h3 class="text-lg font-semibold">{{ activeStepMeta.title }}</h3>
            <p class="text-sm text-muted-foreground">{{ activeStepMeta.description }}</p>
          </div>
        </div>

        <div v-if="datasource.selected" class="flex items-center gap-3 rounded-lg border p-3">
          <EngineLogo :engine="logoOf(datasource.selected.type)" size="sm" />
          <div class="min-w-0">
            <p class="truncate text-sm font-medium">{{ datasource.selected.name }}</p>
            <p class="text-xs text-muted-foreground">
              {{ datasource.selected.type.toUpperCase() }}
              <template v-if="activeStep === 'explore'"> · schéma {{ selectedSchema || datasource.selected.schema || 'non défini' }}</template>
            </p>
          </div>
          <Badge :variant="isQueryableDatasource(datasource.selected.type) ? 'secondary' : 'outline'" class="ml-auto">
            {{ isQueryableDatasource(datasource.selected.type) ? 'Requêtage interactif' : 'Profilage seul' }}
          </Badge>
        </div>

        <Alert v-if="datasource.selected && !isQueryableDatasource(datasource.selected.type) && activeStep === 'ask'">
          <AlertDescription>
            La source active ({{ datasource.selected.type.toUpperCase() }}) est en mode profilage seul : les questions en langage naturel
            demandent une base SQL ou un fichier importé.
          </AlertDescription>
        </Alert>
        <Alert v-else-if="!datasource.selected">
          <AlertDescription>Sélectionnez ou ajoutez une source pour démarrer le parcours.</AlertDescription>
        </Alert>

        <ul class="grid gap-2 text-sm sm:grid-cols-3">
          <li v-for="item in activeStepMeta.benefits" :key="item" class="flex items-center gap-2 text-muted-foreground">
            <Sparkles class="size-4 text-primary" /> {{ item }}
          </li>
        </ul>

        <Button :disabled="activeStepMeta.requiresDatasource && !datasource.selectedId" @click="runCurrentStep">
          <component :is="activeStepMeta.icon" /> {{ activeStepMeta.cta }}
        </Button>
      </div>

      <footer class="mt-6 flex items-center gap-3 border-t pt-4">
        <Button variant="outline" :disabled="activeStepIndex === 0" @click="goPrev"><ArrowLeft /> Précédent</Button>
        <p class="hidden flex-1 truncate text-center text-xs text-muted-foreground sm:block">{{ progressHint }}</p>
        <Button class="ml-auto" :disabled="!canProceed" @click="goNext">{{ nextButtonLabel }} <ArrowRight /></Button>
      </footer>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue';
import { ArrowLeft, ArrowRight, ChartColumn, Check, Database, MessageSquareText, Shapes, Sparkles, TableProperties } from '@lucide/vue';
import EngineLogo from '../../components/datasources/EngineLogo.vue';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useRoute, useRouter } from 'vue-router';
import DataSourceManager from '../../components/common/DataSourceManager.vue';
import { useDatasourceStore } from '../../stores/datasource.store';
import { useDashboardStore } from '../../stores/dashboard.store';
import { isImportedDatasource, isQueryableDatasource } from '../../types';

type WorkflowStep = 'connect' | 'explore' | 'semantic' | 'ask' | 'dashboard';
type StepDefinition = {
  key: WorkflowStep;
  label: string;
  caption: string;
  title: string;
  description: string;
  icon: Component;
  cta: string;
  requiresDatasource: boolean;
  benefits: string[];
  done: boolean;
  locked: boolean;
};

const route = useRoute();
const router = useRouter();
const datasource = useDatasourceStore();
const dashboard = useDashboardStore();
const selectedSchema = ref('');
const stepOrder: WorkflowStep[] = ['connect', 'explore', 'semantic', 'ask', 'dashboard'];
const WORKFLOW_STEP_KEY = 'askme_data_workflow_step';

const isWorkflowStep = (value: unknown): value is WorkflowStep =>
  typeof value === 'string' && stepOrder.includes(value as WorkflowStep);

const storedWorkflowStep = localStorage.getItem(WORKFLOW_STEP_KEY);
const initialStep = isWorkflowStep(route.query.step)
  ? route.query.step
  : isWorkflowStep(storedWorkflowStep)
    ? storedWorkflowStep
    : 'connect';
const activeStep = ref<WorkflowStep>(initialStep);

const steps = computed<StepDefinition[]>(() => {
  const hasSource = Boolean(datasource.selectedId);

  return [
    {
      key: 'connect',
      label: 'Connexion',
      caption: 'Ajouter et tester la source',
      title: 'Connecter la source de donnees',
      description: 'Cree une connexion PostgreSQL ou MongoDB, ou dépose un fichier CSV / XLSX, puis selectionne-la pour continuer.',
      icon: Database,
      cta: 'Tester ou ajouter la source',
      requiresDatasource: false,
      benefits: ['Validation de connexion', 'Selection de la source active', 'Preparation du contexte analytics'],
      done: hasSource,
      locked: false
    },
    {
      key: 'explore',
      label: 'Explorer',
      caption: 'Tables, colonnes, preview',
      title: 'Explorer la structure du dataset',
      description: 'Passe dans Dataset Explorer pour verifier les tables, colonnes et premiers apercus.',
      icon: TableProperties,
      cta: 'Ouvrir Dataset Explorer',
      requiresDatasource: true,
      benefits: ['Inventaire des tables', 'Apercu des lignes', 'Identification des champs utiles'],
      done: false,
      locked: !hasSource
    },
    {
      key: 'semantic',
      label: 'Semantique',
      caption: 'Dimensions, mesures, KPIs',
      title: 'Generer la couche semantique',
      description: 'Transforme les champs techniques en vocabulaire metier exploitable par le Copilot.',
      icon: Shapes,
      cta: 'Ouvrir Semantic Layer',
      requiresDatasource: true,
      benefits: ['Dimensions et mesures', 'Synonymes metier', 'Reduction des hallucinations SQL'],
      done: false,
      locked: !hasSource
    },
    {
      key: 'ask',
      label: 'Questions',
      caption: 'Copilot et SQL',
      title: 'Interroger les donnees avec l IA',
      description: 'Posez une question en langage naturel, vérifiez le SQL généré et analysez le résultat.',
      icon: MessageSquareText,
      cta: 'Ouvrir le Workspace',
      requiresDatasource: true,
      benefits: ['Text-to-SQL', 'Preview de requete', 'Narrative BI et insights'],
      done: false,
      locked: !hasSource
    },
    {
      key: 'dashboard',
      label: 'Dashboard',
      caption: 'Widgets et visualisations',
      title: 'Composer le dashboard final',
      description: 'Transforme les analyses en widgets sauvegardes dans un tableau de bord.',
      icon: ChartColumn,
      cta: 'Ouvrir Dashboard Builder',
      requiresDatasource: false,
      benefits: ['KPI cards', 'Charts interactifs', 'Layout dashboard sauvegarde'],
      done: false,
      locked: false
    }
  ];
});

const activeStepIndex = computed(() => stepOrder.indexOf(activeStep.value));

const activeStepMeta = computed(() => {
  return steps.value.find((step) => step.key === activeStep.value) || steps.value[0];
});

const canProceed = computed(() => {
  if (activeStep.value === 'connect') return Boolean(datasource.selectedId);
  return true;
});

watch(
  () => datasource.selectedId,
  (id) => {
    if (!id) {
      selectedSchema.value = '';
      activeStep.value = 'connect';
      return;
    }
    selectedSchema.value = datasource.selected?.schema || '';
  },
  { immediate: true }
);

watch(
  activeStep,
  (step) => {
    localStorage.setItem(WORKFLOW_STEP_KEY, step);
    if (route.query.step === step) return;
    void router.replace({
      query: {
        ...route.query,
        step
      }
    });
  },
  { immediate: true }
);

watch(
  () => route.query.step,
  (step) => {
    if (!isWorkflowStep(step) || step === activeStep.value) return;
    const target = steps.value.find((item) => item.key === step);
    if (target?.locked) return;
    activeStep.value = step;
  }
);

const logoOf = (type: string) => (isImportedDatasource(type as never) ? 'file' : type);

const nextButtonLabel = computed(() => {
  if (activeStep.value === 'connect') return 'Continuer';
  if (activeStep.value === 'dashboard') return 'Ouvrir dashboard';
  return 'Executer cette etape';
});

const progressHint = computed(() => {
  if (!datasource.selectedId) return 'Le parcours commence par une connexion testee et ajoutee.';
  return `${activeStepMeta.value.label} est l etape active pour ${datasource.selected?.name || 'la source selectionnee'}.`;
});

const selectStep = (step: WorkflowStep) => {
  const target = steps.value.find((item) => item.key === step);
  if (!target || target.locked) return;
  activeStep.value = step;
};

const handleCreated = (id: string) => {
  datasource.setSelected(id);
  selectedSchema.value = datasource.selected?.schema || '';
  activeStep.value = 'explore';
};

const handleSelected = (id: string) => {
  datasource.setSelected(id);
  selectedSchema.value = datasource.selected?.schema || '';
};

const handleTested = (ok: boolean) => {
  if (ok) activeStep.value = 'connect';
};

const goPrev = () => {
  const previous = stepOrder[activeStepIndex.value - 1];
  if (previous) activeStep.value = previous;
};

const goNext = async () => {
  if (activeStep.value === 'connect') {
    activeStep.value = 'explore';
    return;
  }

  await runCurrentStep();
};

const runCurrentStep = async () => {
  if (activeStep.value === 'explore') {
    await goDataset();
    return;
  }

  if (activeStep.value === 'semantic') {
    await goSemantic();
    return;
  }

  if (activeStep.value === 'ask') {
    await goWorkspace();
    return;
  }

  if (activeStep.value === 'dashboard') {
    await goDashboard();
  }
};

const goDataset = async () => {
  if (!datasource.selectedId) return;
  activeStep.value = 'explore';
  const schema = selectedSchema.value || datasource.selected?.schema || '';
  const query = schema ? { schema, from: 'workflow' } : { from: 'workflow' };
  await router.push({ path: `/datasets/${datasource.selectedId}`, query });
};

const goSemantic = async () => {
  if (!datasource.selectedId) return;
  activeStep.value = 'semantic';
  await router.push({ path: `/semantic/${datasource.selectedId}`, query: { from: 'workflow' } });
};

const goWorkspace = async () => {
  activeStep.value = 'ask';
  await router.push({ path: '/workspace', query: { from: 'workflow' } });
};

const goDashboard = async () => {
  activeStep.value = 'dashboard';
  if (!dashboard.current && !dashboard.items.length) {
    await dashboard.fetchAll();
  }
  const target = dashboard.current?.id || dashboard.items[0]?.id || 'main';
  await router.push(`/dashboards/${target}/edit`);
};
</script>