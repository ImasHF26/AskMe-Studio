<template>
  <div :class="['grid min-w-0 gap-1.5', $attrs.class]">
    <Label v-if="label" :id="`${id}-label`" class="text-xs text-muted-foreground">{{ label }}</Label>
    <Select
      :model-value="internalValue"
      :multiple="multiple"
      :disabled="disabled || loading"
      @update:model-value="update"
    >
      <SelectTrigger
        :class="['w-full', density === 'compact' && 'h-8']"
        :aria-label="($attrs['aria-label'] as string) || label"
        :aria-labelledby="label ? `${id}-label` : undefined"
      >
        <UiIcon v-if="prependInnerIcon" :icon="prependInnerIcon" size="16" class="text-muted-foreground" />
        <span v-if="$slots.selection && !multiple" class="min-w-0 truncate"><slot name="selection" :item="selectedItem" /></span>
        <span v-else-if="multiple" class="min-w-0 truncate text-left">{{ multipleLabel || placeholder || '' }}</span>
        <SelectValue v-else :placeholder="placeholder" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem v-for="item in normalized" :key="item.key" :value="item.key" :disabled="item.disabled">{{ item.title }}</SelectItem>
      </SelectContent>
    </Select>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import UiIcon from './UiIcon.vue';
import { fieldId } from './field';

defineOptions({ inheritAttrs: false });
const props = defineProps<{
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  modelValue?: any;
  items?: unknown[];
  itemTitle?: string;
  itemValue?: string;
  label?: string;
  placeholder?: string;
  multiple?: boolean;
  disabled?: boolean;
  loading?: boolean;
  density?: string;
  prependInnerIcon?: string;
}>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const emit = defineEmits<{ 'update:modelValue': [value: any] }>();
const id = fieldId('select');

// Les valeurs Vuetify peuvent être '', null, des nombres ou des objets : on les indexe par une clé texte stable.
const normalized = computed(() =>
  (props.items || []).map((raw, index) => {
    const object = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
    const value = object ? (props.itemValue ? object[props.itemValue] : 'value' in object ? object.value : raw) : raw;
    const title = object ? String(object[props.itemTitle || 'title'] ?? object.label ?? value) : String(raw);
    return { key: `k${index}`, value, title, raw, disabled: Boolean(object?.disabled) };
  })
);
const keyOf = (value: unknown) => normalized.value.find((item) => Object.is(item.value, value) || item.value === value)?.key;
const internalValue = computed(() =>
  props.multiple ? ((props.modelValue as unknown[]) || []).map(keyOf).filter(Boolean) : keyOf(props.modelValue)
);
const selectedItem = computed(() => normalized.value.find((item) => item.key === keyOf(props.modelValue)));
const multipleLabel = computed(() =>
  props.multiple
    ? normalized.value
        .filter((item) => ((props.modelValue as unknown[]) || []).includes(item.value))
        .map((item) => item.title)
        .join(', ')
    : ''
);

const update = (key: unknown) => {
  const valueOf = (k: unknown) => normalized.value.find((item) => item.key === k)?.value;
  emit('update:modelValue', props.multiple ? ((key as unknown[]) || []).map(valueOf) : valueOf(key));
};
</script>
