<template>
  <Teleport to="body">
    <Transition name="slide-y">
      <div
        v-if="modelValue"
        role="status"
        :class="['fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg border px-4 py-2.5 text-sm shadow-lg', TONE_SOFT[tone], 'bg-popover']"
      >
        <slot />
        <slot name="actions" />
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue';
import { TONE_SOFT, toneOf } from './tones';

const props = defineProps<{ modelValue?: boolean; color?: string; timeout?: number | string }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const tone = computed(() => toneOf(props.color));
let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => props.modelValue,
  (open) => {
    clearTimeout(timer);
    const delay = Number(props.timeout ?? 4000);
    if (open && delay > 0) timer = setTimeout(() => emit('update:modelValue', false), delay);
  },
  { immediate: true }
);
onBeforeUnmount(() => clearTimeout(timer));
</script>
