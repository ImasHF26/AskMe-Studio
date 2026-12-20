<template>
  <div :class="['grid gap-1.5', $attrs.class]">
    <Label v-if="label" :for="id" class="text-xs text-muted-foreground">{{ label }}</Label>
    <div class="relative">
      <UiIcon v-if="prependInnerIcon" :icon="prependInnerIcon" size="16" class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        :id="id"
        v-bind="inputAttrs"
        :model-value="modelValue ?? ''"
        :type="type || 'text'"
        :placeholder="placeholder"
        :disabled="disabled"
        :min="min"
        :max="max"
        :step="step"
        :autocomplete="autocomplete"
        :aria-invalid="error ? 'true' : undefined"
        :class="[prependInnerIcon && 'pl-8', (appendInnerIcon || clearable || $slots['append-inner']) && 'pr-9', dense && 'h-8']"
        @update:model-value="update"
        @change="emit('change', $event)"
      />
      <span class="absolute inset-y-0 right-1 flex items-center gap-0.5">
        <slot name="append-inner" />
        <button
          v-if="clearable && modelValue"
          type="button"
          class="rounded p-1 text-muted-foreground hover:text-foreground"
          aria-label="Effacer"
          @click="update('')"
        >
          <X class="size-3.5" />
        </button>
        <button
          v-if="appendInnerIcon"
          type="button"
          class="rounded p-1 text-muted-foreground hover:text-foreground"
          :aria-label="appendInnerLabel || 'Action'"
          @click="emit('click:append-inner', $event)"
        >
          <UiIcon :icon="appendInnerIcon" size="16" />
        </button>
      </span>
    </div>
    <p v-if="error" class="text-xs text-destructive">{{ error }}</p>
    <p v-else-if="hint && persistentHint" class="text-xs text-muted-foreground">{{ hint }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, useAttrs } from 'vue';
import { X } from '@lucide/vue';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import UiIcon from './UiIcon.vue';
import { fieldId, useRules } from './field';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  modelValue?: string | number | null;
  modelModifiers?: Record<string, boolean>;
  label?: string;
  type?: string;
  placeholder?: string;
  hint?: string;
  persistentHint?: boolean;
  prependInnerIcon?: string;
  appendInnerIcon?: string;
  appendInnerLabel?: string;
  clearable?: boolean;
  disabled?: boolean;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  autocomplete?: string;
  density?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rules?: Array<(value: any) => boolean | string>;
}>();
const emit = defineEmits<{
  'update:modelValue': [value: string | number | null];
  change: [event: Event];
  'click:append-inner': [event: MouseEvent];
}>();
const attrs = useAttrs();
const id = (attrs.id as string) || fieldId('field');
const inputAttrs = computed(() => Object.fromEntries(Object.entries(attrs).filter(([key]) => key !== 'class' && key !== 'id')));
const dense = computed(() => props.density === 'compact');
const error = useRules(() => props.modelValue, () => props.rules);

const update = (value: string | number) => {
  if (props.modelModifiers?.number || props.type === 'number') {
    const text = String(value);
    emit('update:modelValue', text.trim() === '' ? null : Number(text));
  } else emit('update:modelValue', value);
};
</script>
