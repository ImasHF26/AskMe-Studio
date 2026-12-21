<template>
  <Button
    type="button"
    variant="ghost"
    size="icon-xs"
    :class="pinned && 'text-primary'"
    :aria-pressed="Boolean(pinned)"
    :aria-label="pinned ? 'Désépingler ce graphique' : 'Épingler ce graphique'"
    :title="pinned ? 'Désépingler' : 'Épingler'"
    :disabled="busy"
    @click="togglePin"
  >
    <LoaderCircle v-if="busy" class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
    <PinOff v-else-if="pinned" class="size-4" aria-hidden="true" />
    <Pin v-else class="size-4" aria-hidden="true" />
  </Button>

  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button type="button" variant="ghost" size="icon-xs" aria-label="Ajouter à un tableau de bord" title="Ajouter à un tableau de bord" :disabled="busy">
        <LayoutDashboard class="size-4" aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="max-h-80 w-72 overflow-y-auto">
      <DropdownMenuLabel>Ajouter à un tableau de bord</DropdownMenuLabel>
      <DropdownMenuItem v-for="board in boards" :key="board.id" :disabled="Boolean(widgetOfMessage(board, messageId))" @select="addTo(board)">
        <span class="truncate">{{ board.name }}</span>
        <Check v-if="widgetOfMessage(board, messageId)" class="ml-auto" aria-label="Déjà ajouté" />
      </DropdownMenuItem>
      <p v-if="!boards.length" class="px-2 py-1.5 text-xs text-muted-foreground">Aucun tableau de bord pour cette source.</p>
      <DropdownMenuSeparator />
      <DropdownMenuItem @select="openCreate"><Plus aria-hidden="true" />Nouveau tableau de bord…</DropdownMenuItem>
      <DropdownMenuItem v-if="pinnedBoard?.widgets.length" @select="show(pinnedBoard)">
        <Pin aria-hidden="true" />Voir les graphiques épinglés ({{ pinnedBoard.widgets.length }})
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>

  <UiDialog v-model="creating" max-width="460" title="Nouveau tableau de bord">
    <form class="grid gap-4 p-5" @submit.prevent="createWithChart">
      <h3 class="text-base font-semibold">Nouveau tableau de bord</h3>
      <UiTextField v-model="name" label="Nom du tableau de bord" variant="outlined" density="comfortable" />
      <div class="flex justify-end gap-2">
        <Button type="button" variant="ghost" @click="creating = false">Annuler</Button>
        <Button type="submit" :disabled="busy || !name.trim()">Créer et ajouter</Button>
      </div>
    </form>
  </UiDialog>
</template>

<script setup lang="ts">
import { Check, LayoutDashboard, LoaderCircle, Pin, PinOff, Plus } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { isPinnedBoard, widgetFromAnswer, widgetOfMessage, type PinnableChart } from '@/lib/pinned-chart';
import { useDashboardStore } from '@/stores/dashboard.store';
import type { Dashboard } from '@/types';

const props = defineProps<PinnableChart>();
const router = useRouter();
const store = useDashboardStore();

const busy = ref(false);
const creating = ref(false);
const name = ref('');

const datasourceId = computed(() => props.info.datasourceId || '');
const pinnedBoard = computed(() => store.items.find((board) => isPinnedBoard(board, datasourceId.value)));
const pinned = computed(() => widgetOfMessage(pinnedBoard.value, props.messageId));
const boards = computed(() => store.items.filter((board) => board.datasourceId === datasourceId.value && !isPinnedBoard(board, datasourceId.value)));

const show = (board: Dashboard) => void router.push(`/dashboards/${board.id}/view`);

const run = async (action: () => Promise<void>, failure: string) => {
  if (busy.value) return;
  busy.value = true;
  try {
    await action();
  } catch {
    toast.error(failure);
  } finally {
    busy.value = false;
  }
};

const add = async (board: Dashboard, message: string) => {
  const updated = await store.addWidgetTo(board.id, widgetFromAnswer(props, board));
  toast.success(message, { action: { label: 'Ouvrir', onClick: () => show(updated) } });
};

const togglePin = () =>
  run(async () => {
    if (pinned.value && pinnedBoard.value) {
      await store.removeWidgetFrom(pinnedBoard.value.id, pinned.value.id);
      toast('Graphique désépinglé');
      return;
    }
    // Liste relue avant de créer : sans elle, un second tableau « épinglés » apparaîtrait.
    if (!pinnedBoard.value) {
      await store.fetchAll();
      if (store.error) throw new Error(store.error);
    }
    const board =
      pinnedBoard.value ||
      (await store.create({
        name: 'Graphiques épinglés',
        description: 'Graphiques épinglés depuis le chat AskMe.',
        datasourceId: datasourceId.value,
        config: { pinned: true }
      }));
    await add(board, 'Graphique épinglé');
  }, 'Le graphique n’a pas pu être épinglé ou désépinglé. Réessayez.');

const addTo = (board: Dashboard) => run(() => add(board, `Ajouté à « ${board.name} »`), 'Le graphique n’a pas pu être ajouté au tableau de bord. Réessayez.');

const openCreate = () => {
  name.value = '';
  creating.value = true;
};

const createWithChart = () =>
  run(async () => {
    const board = await store.create({ name: name.value.trim(), datasourceId: datasourceId.value });
    creating.value = false;
    await add(board, `Ajouté à « ${board.name} »`);
  }, 'Le tableau de bord n’a pas pu être créé avec ce graphique. Réessayez.');
</script>
