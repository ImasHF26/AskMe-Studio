<template>
  <fieldset v-if="items.length" class="color-picker">
    <legend>Couleurs</legend>
    <div class="color-list">
      <label v-for="item in items" :key="item.key">
        <input type="color" :value="item.color" @change="pick(item.key, ($event.target as HTMLInputElement).value)" />
        <span>{{ item.title }}</span>
      </label>
    </div>
    <UiBtn v-if="customized" size="x-small" variant="text" prepend-icon="mdi-refresh" @click="emit('update:modelValue', undefined)">
      Couleurs d’origine
    </UiBtn>
  </fieldset>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { themeMode } from '../../composables/useAppTheme';
import { colorKeys, colorOf, MAIN_COLOR, PALETTE, shapeChart, type ChartType, type Row } from '../../lib/chart';

const props = defineProps<{ columns: string[]; rows: Row[]; chartType: ChartType; modelValue?: Record<string, string> }>();
const emit = defineEmits<{ 'update:modelValue': [value: Record<string, string> | undefined] }>();

const items = computed(() => {
  const palette = PALETTE[themeMode.value === 'dark' ? 'dark' : 'light'];
  return colorKeys(shapeChart(props.columns, props.rows, props.chartType)).map((key, index) => ({
    key,
    title: key === MAIN_COLOR ? 'Couleur du graphique' : key.replace(/_/g, ' '),
    color: colorOf(props.modelValue, key, palette[index % palette.length]).toLowerCase()
  }));
});
const customized = computed(() => Object.keys(props.modelValue ?? {}).length > 0);

const pick = (key: string, color: string) => emit('update:modelValue', { ...props.modelValue, [key]: color });
</script>

<style scoped>
.color-picker {
  display: grid;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--askme-border);
  border-radius: 14px;
  background: var(--askme-subtle-surface);
}

legend {
  padding: 0 4px;
  color: var(--askme-secondary);
  font-size: 12px;
  font-weight: 700;
}

.color-list {
  display: grid;
  max-height: 220px;
  overflow-y: auto;
  gap: 6px;
}

label {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--askme-ink);
  cursor: pointer;
  font-size: 13px;
}

input {
  width: 32px;
  height: 24px;
  flex: none;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
</style>
