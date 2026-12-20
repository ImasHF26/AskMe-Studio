<template>
  <div :class="['min-w-0 px-2 py-1', widths]"><slot /></div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

// Grille à 12 colonnes de Vuetify ; classes écrites en entier pour que Tailwind les génère.
const BASE: Record<string, string> = {
  '12': 'basis-full', '9': 'basis-3/4', '8': 'basis-2/3', '6': 'basis-1/2', '4': 'basis-1/3', '3': 'basis-1/4', '2': 'basis-1/6'
};
const SM: Record<string, string> = {
  '12': 'sm:basis-full', '9': 'sm:basis-3/4', '8': 'sm:basis-2/3', '6': 'sm:basis-1/2', '4': 'sm:basis-1/3', '3': 'sm:basis-1/4', '2': 'sm:basis-1/6'
};
const MD: Record<string, string> = {
  '12': 'md:basis-full', '9': 'md:basis-3/4', '8': 'md:basis-2/3', '6': 'md:basis-1/2', '4': 'md:basis-1/3', '3': 'md:basis-1/4', '2': 'md:basis-1/6'
};
const props = defineProps<{ cols?: string | number; sm?: string | number; md?: string | number }>();
const widths = computed(() => [BASE[String(props.cols ?? 12)] || 'basis-full', props.sm && SM[String(props.sm)], props.md && MD[String(props.md)]]);
</script>
