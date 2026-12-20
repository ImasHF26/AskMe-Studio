<template>
  <div :class="['rounded-xl border bg-card text-card-foreground', variant === 'flat' || variant === 'text' ? 'border-transparent bg-transparent' : '']">
    <div v-if="title || subtitle" class="px-4 pt-4">
      <h3 v-if="title" class="text-base font-semibold">{{ title }}</h3>
      <p v-if="subtitle" class="text-sm text-muted-foreground">{{ subtitle }}</p>
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
defineProps<{ title?: string; subtitle?: string; variant?: string; rounded?: string | boolean }>();
</script>
