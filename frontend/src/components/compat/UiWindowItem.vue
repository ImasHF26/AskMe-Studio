<template>
  <div v-if="visible" role="tabpanel"><slot /></div>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import { WINDOW } from './keys';

const props = defineProps<{ value?: unknown }>();
const active = inject(WINDOW, null);
const visible = computed(() => active?.value === props.value);
</script>
