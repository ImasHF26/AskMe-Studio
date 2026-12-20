<template>
  <li>
    <component
      :is="clickable ? 'button' : 'div'"
      :type="clickable ? 'button' : undefined"
      :class="[
        'flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left text-sm',
        clickable && 'hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
        active && 'bg-accent text-accent-foreground'
      ]"
      :aria-current="active ? 'true' : undefined"
      @click="emit('click', $event)"
    >
      <slot name="prepend"><UiIcon v-if="prependIcon" :icon="prependIcon" size="16" class="text-muted-foreground" /></slot>
      <span class="min-w-0 flex-1">
        <span v-if="title" class="block truncate font-medium">{{ title }}</span>
        <span v-if="subtitle" class="block truncate text-xs text-muted-foreground">{{ subtitle }}</span>
        <slot />
      </span>
      <slot name="append" />
    </component>
  </li>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance } from 'vue';
import UiIcon from './UiIcon.vue';

defineProps<{ title?: string; subtitle?: string; active?: boolean; prependIcon?: string; rounded?: string | boolean }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();
const clickable = computed(() => Boolean(getCurrentInstance()?.vnode.props?.onClick));
</script>
