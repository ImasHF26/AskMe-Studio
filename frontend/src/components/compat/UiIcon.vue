<template>
  <component
    :is="component"
    v-if="component"
    aria-hidden="true"
    :class="['inline-block shrink-0 align-middle', start && 'mr-1.5', toneClass]"
    :style="{ width: px, height: px, color: rawColor }"
  />
</template>

<script setup lang="ts">
import { computed, useSlots, type VNode } from 'vue';
import { resolveIcon } from './icons';
import { TONE_TEXT, toneOf } from './tones';

const props = defineProps<{ icon?: string; size?: string | number; color?: string; start?: boolean }>();
const slots = useSlots();

const slotText = (nodes?: VNode[]): string =>
  (nodes || []).map((node) => (typeof node.children === 'string' ? node.children : Array.isArray(node.children) ? slotText(node.children as VNode[]) : '')).join('');

const name = computed(() => props.icon || slotText(slots.default?.()).trim());
const component = computed(() => resolveIcon(name.value));
const px = computed(() => {
  const size = props.size;
  if (size === 'x-small') return '12px';
  if (size === 'small') return '16px';
  if (size === 'large') return '24px';
  if (size === 'x-large') return '28px';
  return size ? `${Number(size) || 18}px` : '18px';
});
// Couleur CSS libre (#…, var(…)) appliquée telle quelle ; un nom Vuetify devient un ton du thème.
const rawColor = computed(() => (props.color && /^(#|rgb|var\(|hsl|oklch)/.test(props.color) ? props.color : undefined));
const toneClass = computed(() => (rawColor.value ? '' : TONE_TEXT[toneOf(props.color)]));
</script>
