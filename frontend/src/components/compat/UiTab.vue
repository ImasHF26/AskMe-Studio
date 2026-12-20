<template>
  <button
    type="button"
    role="tab"
    :aria-selected="selected"
    :class="[
      '-mb-px inline-flex h-9 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm font-medium transition-colors',
      'focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
      selected ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
    ]"
    @click="tabs?.select(value)"
  >
    <UiIcon v-if="prependIcon" :icon="prependIcon" size="16" />
    <slot />
  </button>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import UiIcon from './UiIcon.vue';
import { TABS } from './keys';

const props = defineProps<{ value?: unknown; prependIcon?: string }>();
const tabs = inject(TABS, null);
const selected = computed(() => tabs?.active.value === props.value);
</script>
