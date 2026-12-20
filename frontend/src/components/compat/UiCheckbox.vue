<template>
  <div :class="['flex items-center gap-2', $attrs.class]">
    <Checkbox :id="id" :model-value="checked" :disabled="disabled" @update:model-value="toggle" />
    <Label v-if="label" :for="id" class="text-sm">{{ label }}</Label>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { fieldId } from './field';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ modelValue?: boolean | unknown[] | null; value?: unknown; label?: string; disabled?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean | unknown[]] }>();
const id = fieldId('checkbox');
// v-model tableau + :value (cases multiples), ou v-model booléen.
const checked = computed(() => (Array.isArray(props.modelValue) ? props.modelValue.includes(props.value) : Boolean(props.modelValue)));
const toggle = (state: unknown) => {
  if (!Array.isArray(props.modelValue)) return emit('update:modelValue', state === true);
  const without = props.modelValue.filter((item) => item !== props.value);
  emit('update:modelValue', state === true ? [...without, props.value] : without);
};
</script>
