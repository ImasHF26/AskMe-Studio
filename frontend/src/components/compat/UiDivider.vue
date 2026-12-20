<template>
  <Separator :orientation="vertical ? 'vertical' : 'horizontal'" />
</template>

<script setup lang="ts">
import { Separator } from '@/components/ui/separator';

defineProps<{ vertical?: boolean }>();
</script>
