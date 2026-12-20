<template>
  <div :class="['bg-card', border && 'border', rounded && 'rounded-xl']"><slot /></div>
</template>

<script setup lang="ts">
defineProps<{ border?: boolean | string; rounded?: boolean | string }>();
</script>
