<template>
  <div :class="['flex items-center gap-2', $attrs.class]">
    <input
      type="range"
      class="h-1.5 w-full cursor-pointer accent-primary"
      :min="min"
      :max="max"
      :step="step"
      :value="modelValue"
      :aria-label="($attrs['aria-label'] as string) || 'Valeur'"
      @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))"
    />
    <span v-if="thumbLabel" class="w-10 text-right text-xs tabular-nums text-muted-foreground">{{ modelValue }}</span>
  </div>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false });
defineProps<{ modelValue?: number; min?: number | string; max?: number | string; step?: number | string; thumbLabel?: boolean | string }>();
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();
</script>
