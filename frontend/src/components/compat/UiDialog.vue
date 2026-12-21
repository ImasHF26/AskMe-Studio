<template>
  <Dialog :open="Boolean(modelValue)" @update:open="emit('update:modelValue', $event)">
    <DialogContent
      :class="['max-h-[90svh] gap-0 overflow-hidden p-0', scrollable && 'flex flex-col']"
      :style="{ maxWidth: `min(${width}, calc(100vw - 2rem))` }"
      :show-close-button="false"
      :aria-describedby="undefined"
    >
      <DialogTitle class="sr-only">{{ title || 'Fenêtre' }}</DialogTitle>
      <div :class="['min-h-0', scrollable ? SCROLL_BODY : 'overflow-y-auto']">
        <slot />
      </div>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

// L'en-tête et le pied restent visibles : seul le texte de la carte défile.
const SCROLL_BODY =
  'flex flex-1 flex-col overflow-hidden [&>*]:flex [&>*]:min-h-0 [&>*]:flex-col [&_[data-slot=card-text]]:min-h-0 [&_[data-slot=card-text]]:overflow-y-auto';

const props = defineProps<{ modelValue?: boolean; maxWidth?: string | number; scrollable?: boolean; title?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const width = computed(() => (props.maxWidth ? (typeof props.maxWidth === 'number' || /^\d+$/.test(props.maxWidth) ? `${props.maxWidth}px` : props.maxWidth) : '32rem'));
</script>
