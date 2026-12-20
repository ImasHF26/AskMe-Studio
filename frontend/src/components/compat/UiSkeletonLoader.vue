<template>
  <div class="grid gap-2" aria-busy="true">
    <Skeleton class="h-24 rounded-xl" />
    <Skeleton class="h-4 w-3/4" />
    <Skeleton class="h-4 w-1/2" />
  </div>
</template>

<script setup lang="ts">
import { Skeleton } from '@/components/ui/skeleton';

defineProps<{ type?: string }>();
</script>
