<template>
  <span
    :class="[
      'inline-flex max-w-full shrink-0 items-center gap-1 rounded-md border font-medium whitespace-nowrap',
      size === 'x-small' ? 'h-5 px-1.5 text-[11px]' : size === 'large' ? 'h-8 px-3 text-sm' : 'h-6 px-2 text-xs',
      variant === 'outlined' ? `bg-transparent ${TONE_TEXT[tone]} border-current/30` : TONE_SOFT[tone]
    ]"
  >
    <UiIcon v-if="prependIcon" :icon="prependIcon" size="12" />
    <span class="truncate"><slot /></span>
    <slot name="append" />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import UiIcon from './UiIcon.vue';
import { TONE_SOFT, TONE_TEXT, toneOf } from './tones';

const props = defineProps<{ color?: string; variant?: string; size?: string; prependIcon?: string }>();
const tone = computed(() => toneOf(props.color));
</script>
