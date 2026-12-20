<template>
  <summary class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
    <span class="min-w-0 flex-1"><slot /></span>
    <ChevronDown class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
  </summary>
</template>

<script setup lang="ts">
import { ChevronDown } from '@lucide/vue';
</script>
