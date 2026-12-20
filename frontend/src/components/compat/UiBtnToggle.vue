<template>
  <div role="group" class="inline-flex items-center gap-0.5 rounded-md border bg-background p-0.5 [&>*]:h-7"><slot /></div>
</template>

<script setup lang="ts">
import { provide } from 'vue';
import { BTN_TOGGLE } from './keys';

const props = defineProps<{ modelValue?: unknown; mandatory?: boolean | string; divided?: boolean; density?: string; color?: string; variant?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: unknown] }>();
provide(BTN_TOGGLE, {
  isActive: (value) => props.modelValue === value,
  select: (value) => {
    if (props.modelValue === value && props.mandatory === undefined) emit('update:modelValue', undefined);
    else emit('update:modelValue', value);
  }
});
</script>
