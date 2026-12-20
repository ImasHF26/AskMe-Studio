<template>
  <div
    role="progressbar"
    :aria-valuenow="indeterminate ? undefined : Math.round(Number(modelValue) || 0)"
    aria-valuemin="0"
    aria-valuemax="100"
    class="relative w-full overflow-hidden rounded-full bg-primary/15"
    :style="{ height: `${Number(height) || 4}px` }"
  >
    <div
      :class="['h-full rounded-full bg-primary transition-[width] duration-300', indeterminate && 'w-1/3 animate-pulse']"
      :style="indeterminate ? undefined : { width: `${Math.min(100, Math.max(0, Number(modelValue) || 0))}%` }"
    />
  </div>
</template>

<script setup lang="ts">
defineProps<{ modelValue?: number | string; height?: number | string; indeterminate?: boolean; color?: string; rounded?: boolean | string }>();
</script>
