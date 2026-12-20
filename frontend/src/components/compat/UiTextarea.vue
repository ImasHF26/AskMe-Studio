<template>
  <div :class="['grid gap-1.5', $attrs.class]">
    <Label v-if="label" :for="id" class="text-xs text-muted-foreground">{{ label }}</Label>
    <Textarea
      :id="id"
      v-bind="inputAttrs"
      :model-value="modelValue ?? ''"
      :rows="rows"
      :placeholder="placeholder"
      :disabled="disabled"
      :class="[autoGrow && 'field-sizing-content', maxRows && 'max-h-[calc(var(--max-rows)*1.5rem+1rem)]']"
      :style="maxRows ? { '--max-rows': maxRows } : undefined"
      @update:model-value="emit('update:modelValue', String($event))"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, useAttrs } from 'vue';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { fieldId } from './field';

defineOptions({ inheritAttrs: false });
defineProps<{
  modelValue?: string | null;
  label?: string;
  rows?: string | number;
  placeholder?: string;
  disabled?: boolean;
  autoGrow?: boolean;
  maxRows?: string | number;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const attrs = useAttrs();
const id = (attrs.id as string) || fieldId('textarea');
const inputAttrs = computed(() => Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== 'class' && key !== 'id')));
</script>
