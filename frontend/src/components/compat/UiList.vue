<template>
  <ul :class="['grid gap-0.5', border && 'rounded-lg border p-1']"><slot /></ul>
</template>

<script setup lang="ts">
defineProps<{ border?: boolean; lines?: string; density?: string; bgColor?: string; rounded?: string | boolean }>();
</script>
