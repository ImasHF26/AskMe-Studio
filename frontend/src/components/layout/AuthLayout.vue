<template>
  <div class="grid min-h-svh bg-background text-foreground lg:grid-cols-[minmax(0,1.1fr)_minmax(420px,1fr)]">
    <aside class="relative hidden overflow-hidden bg-zinc-950 text-zinc-50 lg:flex lg:flex-col lg:justify-between lg:p-10">
      <img :src="brandLogo" alt="AskMe Studio" class="relative h-9 w-auto self-start" />
      <div class="relative max-w-lg space-y-6">
        <h1 class="text-4xl font-semibold tracking-tight text-balance">Interrogez vos données en langage naturel</h1>
        <ul class="grid gap-2.5 text-sm text-zinc-300">
          <li v-for="feature in features" :key="feature" class="flex items-center gap-2.5">
            <Check class="size-4 text-emerald-400" />
            {{ feature }}
          </li>
        </ul>
      </div>
      <p class="relative text-sm text-zinc-400">De la donnée brute à la décision assistée par l'IA</p>
    </aside>

    <main class="flex items-center justify-center p-6 sm:p-10">
      <div class="w-full max-w-sm space-y-6">
        <img :src="iconSrc" alt="AskMe Studio" class="size-10 lg:hidden" />
        <slot />
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { Check } from '@lucide/vue';
import brandLogo from '../../../assets/images/logo_charte_graphique_dark.png';

const iconSrc = '/assets/images/icon_charte_graphique_light.png';
const features = [
  'Analyse conversationnelle',
  'Couche sémantique métier',
  'Génération SQL assistée par IA',
  'Tableaux de bord interactifs',
  'Gouvernance des données'
];
</script>
