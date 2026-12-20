<template>
  <span
    class="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/10 text-primary"
    :style="{ width: `${Number(size) || 32}px`, height: `${Number(size) || 32}px` }"
  >
    <slot />
  </span>
</template>

<script setup lang="ts">
defineProps<{ size?: number | string; color?: string; variant?: string }>();
</script>
