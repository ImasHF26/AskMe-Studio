<template>
  <Sheet :open="Boolean(modelValue)" @update:open="emit('update:modelValue', $event)">
    <SheetContent :side="location === 'left' || location === 'start' ? 'left' : 'right'" class="gap-0 p-0" :style="width ? { width: `${width}px`, maxWidth: '100vw' } : undefined">
      <SheetTitle class="sr-only">{{ title || 'Panneau' }}</SheetTitle>
      <div class="h-full overflow-y-auto"><slot /></div>
    </SheetContent>
  </Sheet>
</template>

<script setup lang="ts">
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

defineProps<{ modelValue?: boolean; location?: string; width?: number | string; temporary?: boolean; title?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
</script>
