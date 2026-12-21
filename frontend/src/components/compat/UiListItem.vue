<template>
  <li :class="['flex items-center rounded-md', clickable && 'hover:bg-muted', active && 'bg-accent text-accent-foreground']">
    <component
      :is="clickable ? 'button' : 'div'"
      :type="clickable ? 'button' : undefined"
      :class="[
        'flex min-w-0 flex-1 items-center gap-3 rounded-md px-2.5 py-2 text-left text-sm',
        clickable && 'focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none'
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
    </component>
    <!-- Hors du bouton : l'action de fin de ligne est souvent un autre bouton. -->
    <slot name="append" />
  </li>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance } from 'vue';
import UiIcon from './UiIcon.vue';

defineProps<{ title?: string; subtitle?: string; active?: boolean; prependIcon?: string; rounded?: string | boolean }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();
const clickable = computed(() => Boolean(getCurrentInstance()?.vnode.props?.onClick));
</script>
