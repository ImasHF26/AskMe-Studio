<template>
  <div :class="['flex items-center gap-2', $attrs.class]">
    <Switch
      :id="id"
      :model-value="Boolean(modelValue)"
      :disabled="disabled"
      :aria-label="($attrs['aria-label'] as string) || undefined"
      @update:model-value="emit('update:modelValue', Boolean($event))"
    />
    <Label v-if="label" :for="id" class="text-sm">{{ label }}</Label>
  </div>
</template>

<script setup lang="ts">
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { fieldId } from './field';

defineOptions({ inheritAttrs: false });
defineProps<{ modelValue?: boolean | null; label?: string; disabled?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const id = fieldId('switch');
</script>
