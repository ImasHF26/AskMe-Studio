<template>
  <UiTextField
    v-bind="$attrs"
    :model-value="modelValue"
    :label="label"
    :list="listId"
    :clearable="clearable"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <datalist :id="listId">
    <option v-for="item in options" :key="item.value" :value="item.value">{{ item.title }}</option>
  </datalist>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import UiTextField from './UiTextField.vue';
import { fieldId } from './field';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ modelValue?: string | null; items?: Array<string | { title: string; value: string }>; label?: string; clearable?: boolean }>();
const options = computed(() => (props.items || []).map((item) => (typeof item === 'string' ? { title: item, value: item } : item)));
const emit = defineEmits<{ 'update:modelValue': [value: string | number | null] }>();
const listId = fieldId('options');
</script>
