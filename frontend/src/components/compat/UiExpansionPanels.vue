<template>
  <div class="divide-y rounded-lg border"><slot /></div>
</template>

<script setup lang="ts">
defineProps<{ variant?: string }>();
</script>
