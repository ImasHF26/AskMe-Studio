<template>
  <Loader2 v-if="indeterminate" class="animate-spin text-primary" :style="{ width: px, height: px }" aria-label="Chargement" />
  <span v-else class="relative inline-flex items-center justify-center" :style="{ width: px, height: px }">
    <svg viewBox="0 0 36 36" class="absolute inset-0 -rotate-90" aria-hidden="true">
      <circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" class="text-primary/15" :stroke-width="stroke" />
      <circle
        cx="18"
        cy="18"
        r="15.5"
        fill="none"
        stroke="currentColor"
        class="text-primary"
        :stroke-width="stroke"
        stroke-linecap="round"
        :stroke-dasharray="`${(Math.min(100, Math.max(0, Number(modelValue) || 0)) / 100) * 97.4} 97.4`"
      />
    </svg>
    <span class="relative text-xs font-medium"><slot /></span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Loader2 } from '@lucide/vue';

const props = defineProps<{ modelValue?: number | string; size?: number | string; width?: number | string; indeterminate?: boolean; color?: string }>();
const px = computed(() => `${Number(props.size) || 20}px`);
const stroke = computed(() => Math.max(2, ((Number(props.width) || 3) * 36) / (Number(props.size) || 20)));
</script>
