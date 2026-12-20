<template>
  <div
    role="alert"
    :class="[
      'relative flex items-start gap-2.5 rounded-lg border px-3.5 text-sm',
      density === 'compact' ? 'py-2' : 'py-3',
      TONE_SOFT[tone],
      tone === 'neutral' && 'bg-card text-card-foreground border-border'
    ]"
  >
    <component :is="icon" class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
    <div class="min-w-0 flex-1 text-foreground/90 [&_strong]:text-foreground">
      <p v-if="title" class="font-medium text-foreground">{{ title }}</p>
      <slot>{{ text }}</slot>
    </div>
    <button
      v-if="closable"
      type="button"
      class="-mr-1 rounded p-0.5 opacity-70 hover:opacity-100"
      aria-label="Fermer"
      @click="emit('click:close')"
    >
      <X class="size-4" />
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from '@lucide/vue';
import { TONE_SOFT, toneOf } from './tones';

const props = defineProps<{ type?: string; color?: string; title?: string; text?: string; density?: string; variant?: string; closable?: boolean }>();
const emit = defineEmits<{ 'click:close': [] }>();
const tone = computed(() => toneOf(props.type || props.color || 'info'));
const icon = computed(() => ({ danger: CircleAlert, warning: TriangleAlert, success: CircleCheck, info: Info, neutral: Info })[tone.value]);
</script>
