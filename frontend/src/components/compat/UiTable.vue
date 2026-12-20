<template>
  <div :class="['ui-table relative w-full overflow-auto', fixedHeader && 'ui-table--fixed', $attrs.class]" :style="height ? { maxHeight: height } : undefined">
    <table class="w-full caption-bottom text-sm" :class="density === 'compact' && 'ui-table--compact'"><slot /></table>
  </div>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false });
defineProps<{ density?: string; fixedHeader?: boolean; height?: string }>();
</script>

<style>
.ui-table th {
  height: 2.5rem;
  padding: 0 0.75rem;
  text-align: left;
  font-weight: 500;
  color: var(--muted-foreground);
  white-space: nowrap;
  border-bottom: 1px solid var(--border);
}
.ui-table td {
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid var(--border);
}
.ui-table--compact th {
  height: 2rem;
}
.ui-table--compact td {
  padding: 0.3rem 0.75rem;
}
.ui-table tbody tr:hover {
  background: color-mix(in oklch, var(--muted) 50%, transparent);
}
.ui-table--fixed thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--card);
}
</style>
