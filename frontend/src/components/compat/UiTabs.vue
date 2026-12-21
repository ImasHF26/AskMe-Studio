<template>
  <div role="tablist" :class="['flex items-center gap-1 overflow-x-auto overflow-y-hidden border-b', $attrs.class]">
    <slot />
  </div>
</template>

<script setup lang="ts">
import { provide, toRef } from 'vue';
import { TABS } from './keys';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ modelValue?: unknown; color?: string; density?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: unknown] }>();
provide(TABS, { active: toRef(props, 'modelValue'), select: (value) => emit('update:modelValue', value) });
</script>
