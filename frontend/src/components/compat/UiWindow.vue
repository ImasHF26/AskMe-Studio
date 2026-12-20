<template>
  <div><slot /></div>
</template>

<script setup lang="ts">
import { provide, toRef } from 'vue';
import { WINDOW } from './keys';

const props = defineProps<{ modelValue?: unknown }>();
provide(WINDOW, toRef(props, 'modelValue'));
</script>
