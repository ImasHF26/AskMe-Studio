<template>
  <Dialog :open="Boolean(modelValue)" @update:open="emit('update:modelValue', $event)">
    <DialogContent
      :class="['max-h-[90svh] gap-0 overflow-hidden p-0', scrollable && 'flex flex-col']"
      :style="{ maxWidth: width }"
      :show-close-button="false"
      :aria-describedby="undefined"
    >
      <DialogTitle class="sr-only">{{ title || 'Fenêtre' }}</DialogTitle>
      <div :class="['min-h-0', scrollable ? 'flex flex-1 flex-col overflow-hidden' : 'overflow-y-auto']">
        <slot />
      </div>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

const props = defineProps<{ modelValue?: boolean; maxWidth?: string | number; scrollable?: boolean; title?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const width = computed(() => (props.maxWidth ? (typeof props.maxWidth === 'number' || /^\d+$/.test(props.maxWidth) ? `${props.maxWidth}px` : props.maxWidth) : '32rem'));
</script>
