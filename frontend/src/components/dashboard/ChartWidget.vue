<template>
  <UiSheet
    class="p-4 chart-shell"
    :class="{ 'chart-fullscreen': isFullscreen }"
    rounded="xl"
    border
  >
    <div v-if="isFullscreen" class="chart-backdrop" @click="toggleFullscreen" />

    <div class="chart-header">
      <div>
        <span class="eyebrow">AskMe Visual</span>
        <strong>{{ chartTypeLabel }}</strong>
      </div>
      <div class="flex items-center gap-2">
        <UiChip v-if="hasForecast" size="x-small" color="purple" variant="flat" prepend-icon="mdi-chart-timeline-variant">
          Prévision
        </UiChip>
        <UiChip size="x-small" color="primary" variant="tonal">{{ rows.length }} lignes</UiChip>
        <UiBtn
          :icon="isFullscreen ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'"
          size="x-small"
          variant="text"
          :title="isFullscreen ? 'Réduire' : 'Plein écran'"
          @click="toggleFullscreen"
        />
      </div>
    </div>

    <div v-if="hasTimeHierarchy && chartType !== 'table'" class="time-drill-controls">
      <span>Hiérarchie temporelle :</span>
      <UiBtn size="x-small" variant="text" :disabled="activeTimeLevel === 'year'" @click="rollUpTime('year')">
        Année
      </UiBtn>
      <template v-if="drillPath.year">
        <UiIcon icon="mdi-chevron-right" size="14" />
        <UiBtn size="x-small" variant="text" :disabled="activeTimeLevel === 'quarter'" @click="rollUpTime('quarter')">
          {{ drillPath.year }}
        </UiBtn>
      </template>
      <template v-if="drillPath.quarter">
        <UiIcon icon="mdi-chevron-right" size="14" />
        <span>{{ quarterLabel(drillPath.quarter) }}</span>
      </template>
      <span class="drill-hint">Cliquez une année ou un trimestre pour détailler.</span>
    </div>

    <div class="chart-body" :class="{ 'chart-body-fullscreen': isFullscreen }">
      <div v-if="!rows.length" class="empty-state">Aucune donnée à afficher.</div>

      <div v-else-if="!chartColumns.length" class="empty-state">Les colonnes du résultat sont absentes.</div>

      <div v-else-if="isTable" class="table-wrap">
        <table>
          <thead>
            <tr>
              <th v-for="column in chartColumns" :key="column">{{ column }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, idx) in rows" :key="idx">
              <td v-for="column in chartColumns" :key="column">{{ row[column] }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div
        v-else
        ref="chartEl"
        class="apex-chart"
        :style="{ height: `${chartHeight}px`, minHeight: '260px' }"
      />
    </div>
  </UiSheet>
</template>

<script setup lang="ts">
import ApexCharts, { type ApexOptions } from 'apexcharts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

type ChartType = 'line' | 'bar' | 'pie' | 'table';

const props = defineProps<{
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
  chartType: ChartType;
}>();

const chartEl = ref<HTMLElement | null>(null);
const chartInstanceId = `chart_${Math.random().toString(36).slice(2, 9)}`;
let chart: ApexCharts | null = null;
const chartHeight = ref(320);
const isFullscreen = ref(false);
const drillPath = ref<{ year: string | null; quarter: string | null }>({ year: null, quarter: null });

const DEFAULT_PALETTE = ['#005A9C', '#B2182B', '#006D2C', '#6A3D9A', '#8C510A', '#006D77', '#333333'];
const MONTH_NAMES = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];

const chartColumns = computed(() => {
  if (props.columns.length) return props.columns;
  return props.rows[0] ? Object.keys(props.rows[0]) : [];
});

const normalizeColumnName = (column: string) =>
  column
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const timeHierarchyColumns = computed(() => {
  const findColumn = (role: 'year' | 'quarter' | 'month') =>
    chartColumns.value.find((column) => {
      const key = normalizeColumnName(column);
      if (role === 'year') return ['year', 'annee', 'an', 'fiscalyear', 'anneefiscale'].includes(key);
      if (role === 'quarter') return ['quarter', 'trimestre', 'qtr', 'fiscalquarter', 'trimestrefiscal'].includes(key);
      return ['month', 'mois', 'monthname', 'nommois', 'monthnumber', 'numerodumois'].includes(key);
    });

  return {
    year: findColumn('year'),
    quarter: findColumn('quarter'),
    month: findColumn('month')
  };
});

const hasTimeHierarchy = computed(
  () => Boolean(timeHierarchyColumns.value.year && timeHierarchyColumns.value.quarter && timeHierarchyColumns.value.month)
);

const activeTimeLevel = computed<'year' | 'quarter' | 'month'>(() =>
  !drillPath.value.year ? 'year' : !drillPath.value.quarter ? 'quarter' : 'month'
);

const toggleFullscreen = () => {
  isFullscreen.value = !isFullscreen.value;
  if (isFullscreen.value && typeof window !== 'undefined') {
    chartHeight.value = Math.max(460, window.innerHeight - 160);
  } else {
    chartHeight.value = 320;
  }
  void renderChart();
};

const handleWindowResize = () => {
  if (isFullscreen.value && typeof window !== 'undefined') {
    const nextH = Math.max(460, window.innerHeight - 160);
    if (Math.abs(nextH - chartHeight.value) > 10) {
      chartHeight.value = nextH;
      void renderChart();
    }
  }
};

const chartTypeLabel = computed(() => {
  const labels: Record<ChartType, string> = {
    line: 'Courbe chronologique',
    bar: 'Comparaison',
    pie: 'Répartition',
    table: 'Tableau'
  };
  return labels[effectiveChartType.value] || labels.table;
});

const labelColumn = computed(() => {
  if (hasTimeHierarchy.value) return timeHierarchyColumns.value[activeTimeLevel.value] || chartColumns.value[0] || 'label';
  if (chartColumns.value.length <= 1) return chartColumns.value[0] || 'label';
  return chartColumns.value[0];
});

const isTemporalColumn = (column: string) => {
  const key = normalizeColumnName(column);
  return (
    ['year', 'annee', 'an', 'quarter', 'trimestre', 'month', 'mois', 'date', 'period', 'periode'].includes(key) ||
    /^(date|datetime|timestamp)|(?:date|datetime|timestamp)$/.test(key)
  );
};

const valueColumn = computed<string | undefined>(() => {
  if (chartColumns.value.length <= 1) return undefined;
  const hierarchyColumns = hasTimeHierarchy.value
    ? Object.values(timeHierarchyColumns.value).filter((column): column is string => Boolean(column))
    : [];
  const otherCols = chartColumns.value.filter(
    (column) =>
      column !== labelColumn.value &&
      column !== 'Type' &&
      column !== 'type' &&
      !hierarchyColumns.includes(column) &&
      !isTemporalColumn(column)
  );

  // Prefer metric-named numeric columns
  const metricKeywords = [
    'nombre',
    'count',
    'total',
    'ca',
    'montant',
    'amount',
    'chiffre',
    'vente',
    'sales',
    'revenue',
    'quantite',
    'quantity',
    'profit',
    'marge',
    'valeur',
    'sum',
    'avg'
  ];
  const preferred = otherCols.find((col) => {
    const lower = col.toLowerCase();
    const isMetricNamed = metricKeywords.some((k) => lower.includes(k));
    const hasNum = props.rows.some((row) => {
      const v = row[col];
      return typeof v === 'number' || (typeof v === 'string' && !isNaN(Number(v)) && v.trim() !== '');
    });
    return isMetricNamed && hasNum;
  });
  if (preferred) return preferred;

  // Otherwise, first non-label column that has numbers
  const anyNumeric = otherCols.find((col) =>
    props.rows.some((row) => {
      const v = row[col];
      return typeof v === 'number' || (typeof v === 'string' && !isNaN(Number(v)) && v.trim() !== '');
    })
  );
  if (anyNumeric) return anyNumeric;

  return undefined;
});

const dimensionColumns = computed(() => {
  const hierarchyColumns = hasTimeHierarchy.value
    ? Object.values(timeHierarchyColumns.value).filter((column): column is string => Boolean(column))
    : [];
  return chartColumns.value.filter(
    (column) =>
      column !== valueColumn.value &&
      column !== 'Type' &&
      column !== 'type' &&
      !hierarchyColumns.includes(column)
  );
});

const isMultiSeriesChart = computed(
  () =>
    props.chartType !== 'table' &&
    Boolean(valueColumn.value) &&
    ((!hasTimeHierarchy.value && dimensionColumns.value.length === 2) ||
      (hasTimeHierarchy.value && dimensionColumns.value.length === 1))
);

const isTable = computed(
  () =>
    props.chartType === 'table' ||
    !valueColumn.value ||
    (!hasTimeHierarchy.value && dimensionColumns.value.length === 0) ||
    dimensionColumns.value.length > 2
);

const effectiveChartType = computed<ChartType>(() => {
  if (isTable.value) return 'table';
  if (isMultiSeriesChart.value) {
    const hasTemporalSeries = hasTimeHierarchy.value || dimensionColumns.value.some(isTemporalColumn);
    return props.chartType === 'line' && hasTemporalSeries ? 'line' : 'bar';
  }
  return props.chartType;
});

const parseNumericValue = (val: unknown): number => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined || val === '') return 0;
  const num = Number(String(val).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? num : 0;
};

const formatRowLabel = (row: Record<string, any>, fallbackKey: string): string => {
  if (row.periode !== undefined && row.periode !== null) return String(row.periode);
  if (row.period !== undefined && row.period !== null) return String(row.period);

  const monthKeys = ['mois', 'month', 'nom_mois', 'month_name'];
  const yearKeys = ['annee', 'year', 'an'];

  const foundMonthKey = Object.keys(row).find((k) => monthKeys.includes(k.toLowerCase()));
  const foundYearKey = Object.keys(row).find((k) => yearKeys.includes(k.toLowerCase()));

  if (foundMonthKey && foundYearKey) {
    const rawMonth = row[foundMonthKey];
    const rawYear = row[foundYearKey];
    const monthNames = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
    const monthNum = Number(rawMonth);
    if (Number.isInteger(monthNum) && monthNum >= 1 && monthNum <= 12) {
      return `${monthNames[monthNum - 1]} ${rawYear}`;
    }
    return `${rawMonth} ${rawYear}`;
  }

  if (foundMonthKey && !foundYearKey) {
    const rawMonth = row[foundMonthKey];
    const monthNames = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
    const monthNum = Number(rawMonth);
    if (Number.isInteger(monthNum) && monthNum >= 1 && monthNum <= 12) {
      return monthNames[monthNum - 1];
    }
  }

  return String(row[fallbackKey] ?? 'N/A');
};

interface ChartRow {
  label: string;
  value: number;
  isForecast: boolean;
  yearValue?: string;
  quarterValue?: string;
}

const formatMonth = (value: unknown) => {
  const monthNumber = Number(value);
  return Number.isInteger(monthNumber) && monthNumber >= 1 && monthNumber <= 12
    ? MONTH_NAMES[monthNumber - 1]
    : String(value ?? 'N/A');
};

const quarterLabel = (value: unknown) => {
  const raw = String(value ?? '');
  const number = raw.match(/\d+/)?.[0];
  return number ? `T${number}` : raw;
};

const timeBucketForRow = (row: Record<string, string | number | null>) => {
  const hierarchy = timeHierarchyColumns.value;
  if (!hierarchy.year || !hierarchy.quarter || !hierarchy.month) return undefined;
  const yearValue = String(row[hierarchy.year] ?? '');
  const quarterValue = String(row[hierarchy.quarter] ?? '');
  if (drillPath.value.year && yearValue !== drillPath.value.year) return undefined;
  if (drillPath.value.quarter && quarterValue !== drillPath.value.quarter) return undefined;

  const rawValue =
    activeTimeLevel.value === 'year'
      ? yearValue
      : activeTimeLevel.value === 'quarter'
        ? quarterValue
        : String(row[hierarchy.month] ?? '');
  const yearNumber = Number(yearValue.match(/\d+/)?.[0] || 0);
  const quarterNumber = Number(quarterValue.match(/\d+/)?.[0] || 0);
  return {
    key: activeTimeLevel.value === 'month' ? `${yearValue}|${quarterValue}|${rawValue}` : rawValue,
    label:
      activeTimeLevel.value === 'quarter'
        ? quarterLabel(rawValue)
        : activeTimeLevel.value === 'month'
          ? formatMonth(rawValue)
          : rawValue,
    sortValue:
      activeTimeLevel.value === 'year'
        ? yearNumber
        : activeTimeLevel.value === 'quarter'
          ? yearNumber * 10 + quarterNumber
          : yearNumber * 100 + quarterNumber * 10 + monthSortValue(rawValue),
    yearValue,
    quarterValue
  };
};

const monthSortValue = (value: string) => {
  const numericMonth = Number(value);
  if (Number.isInteger(numericMonth) && numericMonth >= 1 && numericMonth <= 12) return numericMonth;
  const normalizedMonth = normalizeColumnName(value);
  const index = MONTH_NAMES.findIndex((month) => normalizeColumnName(month) === normalizedMonth);
  return index < 0 ? 0 : index + 1;
};

const aggregateTimeRows = (): ChartRow[] => {
  const aggregates = new Map<string, ChartRow>();
  for (const row of props.rows) {
    const bucket = timeBucketForRow(row);
    if (!bucket) continue;
    const existing = aggregates.get(bucket.key);
    if (existing) {
      existing.value += parseNumericValue(row[valueColumn.value || '']);
    } else {
      aggregates.set(bucket.key, {
        label: bucket.label,
        value: parseNumericValue(row[valueColumn.value || '']),
        isForecast: false,
        yearValue: bucket.yearValue,
        quarterValue: bucket.quarterValue
      });
    }
  }
  return Array.from(aggregates.values());
};

const chartRows = computed<ChartRow[]>(() =>
  hasTimeHierarchy.value
    ? aggregateTimeRows()
    : props.rows.map((row) => ({
        label: formatRowLabel(row, labelColumn.value),
        value: parseNumericValue(row[valueColumn.value || '']),
        isForecast:
          String(row[labelColumn.value] ?? '').includes('Prévision') ||
          String(row.Type ?? '').includes('Prévision') ||
          String(row.type ?? '').includes('Prévision')
      }))
);

const hasForecast = computed(() => chartRows.value.some((row) => row.isForecast));

const multiSeriesData = computed(() => {
  const dimensionValues = dimensionColumns.value;
  const temporalDimension =
    !hasTimeHierarchy.value && effectiveChartType.value === 'line'
      ? dimensionValues.find(isTemporalColumn)
      : undefined;
  const categoryColumn = hasTimeHierarchy.value
    ? undefined
    : temporalDimension || dimensionValues[0];
  const seriesColumn = hasTimeHierarchy.value
    ? dimensionValues[0]
    : dimensionValues.find((column) => column !== categoryColumn);
  if (!categoryColumn || !seriesColumn) {
    if (!hasTimeHierarchy.value || !seriesColumn) {
      return { categories: [] as string[], series: [] as Array<{ name: string; data: Array<number | null> }> };
    }
  }

  const valuesByPair = new Map<string, number>();
  const totalsBySeries = new Map<string, number>();
  const totalsByCategory = new Map<string, number>();
  const sortByCategory = new Map<string, number>();
  const categoryOrder: string[] = [];
  const seenCategories = new Set<string>();
  for (const row of props.rows) {
    const bucket = hasTimeHierarchy.value ? timeBucketForRow(row) : undefined;
    if (hasTimeHierarchy.value && !bucket) continue;
    const category = bucket?.label || String(row[categoryColumn || ''] ?? 'N/A');
    const seriesName = String(row[seriesColumn || ''] ?? 'N/A');
    const value = parseNumericValue(row[valueColumn.value || '']);
    const pair = JSON.stringify([category, seriesName]);
    if (!seenCategories.has(category)) {
      seenCategories.add(category);
      categoryOrder.push(category);
    }
    if (bucket) {
      sortByCategory.set(category, bucket.sortValue);
    } else if (temporalDimension) {
      const rawValue = String(row[temporalDimension] ?? '');
      const numericValue = Number(rawValue);
      const parsedDate = Date.parse(rawValue);
      sortByCategory.set(category, Number.isFinite(numericValue) ? numericValue : parsedDate);
    }
    valuesByPair.set(pair, (valuesByPair.get(pair) || 0) + value);
    totalsBySeries.set(seriesName, (totalsBySeries.get(seriesName) || 0) + value);
    totalsByCategory.set(category, (totalsByCategory.get(category) || 0) + value);
  }

  const topSeries = Array.from(totalsBySeries.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name]) => name);
  const otherSeriesNames = new Set(Array.from(totalsBySeries.keys()).filter((name) => !topSeries.includes(name)));
  const seriesNames = otherSeriesNames.size ? [...topSeries, 'Autres'] : topSeries;
  const orderedCategories = hasTimeHierarchy.value || temporalDimension
    ? categoryOrder.sort((a, b) => {
        const aSort = sortByCategory.get(a);
        const bSort = sortByCategory.get(b);
        return aSort !== undefined && bSort !== undefined && Number.isFinite(aSort) && Number.isFinite(bSort)
          ? aSort - bSort
          : a.localeCompare(b);
      })
    : Array.from(totalsByCategory.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([name]) => name);
  const otherCategoryLabel = 'Autres catégories';
  const categories = hasTimeHierarchy.value || temporalDimension ? orderedCategories : orderedCategories.slice(0, 24);
  const otherCategoryNames = new Set(orderedCategories.filter((name) => !categories.includes(name)));
  if (otherCategoryNames.size) categories.push(otherCategoryLabel);
  return {
    categories,
    series: seriesNames.map((name) => ({
      name,
      data: categories.map((category) => {
        const categoryNames = category === otherCategoryLabel ? Array.from(otherCategoryNames) : [category];
        const seriesValues = name === 'Autres' ? Array.from(otherSeriesNames) : [name];
        const total = categoryNames.reduce(
          (categoryTotal, categoryName) =>
            categoryTotal +
            seriesValues.reduce(
              (seriesTotal, seriesName) =>
                seriesTotal + (valuesByPair.get(JSON.stringify([categoryName, seriesName])) || 0),
              0
            ),
          0
        );
        return categoryNames.length === 1 && seriesValues.length === 1
          ? valuesByPair.get(JSON.stringify([categoryNames[0], seriesValues[0]])) ?? null
          : total;
      })
    }))
  };
});

const rollUpTime = (level: 'year' | 'quarter') => {
  if (level === 'year') drillPath.value = { year: null, quarter: null };
  else drillPath.value = { year: drillPath.value.year, quarter: null };
};

const drillDownTime = (dataPointIndex: number) => {
  const label = isMultiSeriesChart.value
    ? multiSeriesData.value.categories[dataPointIndex]
    : chartRows.value[dataPointIndex]?.label;
  const row = chartRows.value.find((candidate) => candidate.label === label);
  if (!row) return;
  if (activeTimeLevel.value === 'year' && row.yearValue) {
    drillPath.value = { year: row.yearValue, quarter: null };
  } else if (activeTimeLevel.value === 'quarter' && row.quarterValue) {
    drillPath.value = { ...drillPath.value, quarter: row.quarterValue };
  }
};

const buildOptions = (): ApexOptions => {
  const categories = isMultiSeriesChart.value ? multiSeriesData.value.categories : chartRows.value.map((row) => row.label);
  const values = chartRows.value.map((row) => row.value);
  const isBar = effectiveChartType.value === 'bar';
  const isLine = effectiveChartType.value === 'line';
  const isPie = effectiveChartType.value === 'pie';

  // Determine colors based on forecast or default palette
  let colors: string[];
  if (isMultiSeriesChart.value) {
    colors = DEFAULT_PALETTE;
  } else if (hasForecast.value) {
    colors = chartRows.value.map((r) => (r.isForecast ? '#6A3D9A' : DEFAULT_PALETTE[0]));
  } else if (isPie) {
    colors = DEFAULT_PALETTE;
  } else {
    colors = [DEFAULT_PALETTE[0]];
  }

  const common: ApexOptions = {
    chart: {
      id: chartInstanceId,
      background: 'transparent',
      foreColor: '#64748b',
      height: chartHeight.value,
      width: '100%',
      redrawOnParentResize: false,
      redrawOnWindowResize: false,
      toolbar: { show: false },
      animations: {
        enabled: true,
        easing: 'easeinout',
        speed: 400
      },
      ...(hasTimeHierarchy.value
        ? {
            events: {
              dataPointSelection: (_event, _chartContext, config) => drillDownTime(config.dataPointIndex)
            }
          }
        : {})
    },
    dataLabels: { enabled: isPie || isFullscreen.value },
    grid: {
      borderColor: 'rgba(148, 163, 184, 0.15)',
      strokeDashArray: 4
    },
    legend: {
      show: isMultiSeriesChart.value || isPie,
      labels: { colors: '#64748b' }
    },
    stroke: {
      curve: 'smooth',
      width: isBar ? 0 : 3
    },
    markers: {
      size: hasTimeHierarchy.value && isLine ? 5 : 0,
      hover: { size: 7 }
    },
    colors,
    tooltip: {
      theme: 'dark',
      shared: isMultiSeriesChart.value,
      intersect: !isMultiSeriesChart.value,
      style: { fontSize: '12px' }
    }
  };

  if (isPie) {
    return {
      ...common,
      chart: { ...common.chart, type: 'donut' },
      labels: categories,
      plotOptions: {
        pie: {
          donut: {
            size: '64%',
            labels: {
              show: true,
              total: {
                show: true,
                label: 'Total',
                color: '#64748b'
              }
            }
          }
        }
      },
      series: values
    };
  }

  const xyType = isLine ? 'line' : 'bar';
  return {
    ...common,
    chart: { ...common.chart, type: xyType },
    fill: {
      opacity: xyType === 'bar' ? 0.95 : 0.22,
      type: xyType === 'bar' ? 'solid' : 'gradient',
      gradient: {
        shade: 'dark',
        opacityFrom: 0.72,
        opacityTo: 0.08,
        stops: [0, 90, 100]
      }
    },
    plotOptions: {
      bar: {
        borderRadius: 4,
        distributed: hasForecast.value && !isMultiSeriesChart.value,
        horizontal: isMultiSeriesChart.value && categories.length > 10,
        columnWidth: categories.length > 8 ? '58%' : '44%'
      }
    },
    series: isMultiSeriesChart.value
      ? multiSeriesData.value.series
      : [
          {
            name: valueColumn.value || 'Valeur',
            data: values
          }
        ],
    xaxis: {
      categories,
      labels: {
        rotate: -20,
        trim: true,
        style: { colors: '#64748b', fontSize: '11px' }
      },
      axisBorder: { show: false },
      axisTicks: { show: false }
    },
    yaxis: {
      labels: {
        style: { colors: '#64748b', fontSize: '11px' }
      }
    }
  };
};

const renderChart = async () => {
  await nextTick();
  if (!chartEl.value || isTable.value || !chartRows.value.length) {
    if (chart) {
      chart.destroy();
      chart = null;
    }
    return;
  }

  // Always destroy cleanly before rendering to eliminate ApexCharts SVG wipe-out bugs
  if (chart) {
    chart.destroy();
    chart = null;
  }
  chartEl.value.innerHTML = '';

  const options = buildOptions();
  const nextChart = new ApexCharts(chartEl.value, options);
  try {
    await nextChart.render();
    chart = nextChart;
  } catch (err) {
    chart = null;
    chartEl.value.innerHTML = '';
    console.warn('[ChartWidget] Erreur lors du rendu ApexCharts :', err);
  }
};

onMounted(async () => {
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', handleWindowResize);
  }
  await nextTick();
  void renderChart();
});

watch(
  [() => props.chartType, () => chartColumns.value.join('|'), () => JSON.stringify(props.rows)],
  async () => {
    await nextTick();
    void renderChart();
  }
);

watch(
  () => chartColumns.value.join('|'),
  () => {
    drillPath.value = { year: null, quarter: null };
  }
);

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', handleWindowResize);
  }
  if (chart) {
    chart.destroy();
    chart = null;
  }
});
</script>

<style scoped>
.chart-shell {
  display: flex;
  flex-direction: column;
  min-height: 0;
  width: 100%;
  max-width: 100%;
  overflow: hidden;
  border-color: var(--askme-border) !important;
  background: var(--askme-panel-gradient) !important;
  box-shadow: var(--askme-shadow);
  position: relative;
}

.chart-backdrop {
  position: fixed;
  inset: 0;
  z-index: -1;
  background: rgba(0, 0, 0, 0.65);
  backdrop-filter: blur(8px);
}

.chart-shell.chart-fullscreen {
  position: fixed;
  top: 20px;
  left: 20px;
  right: 20px;
  bottom: 20px;
  z-index: 99999;
  width: auto;
  max-width: none;
  height: auto;
  max-height: none;
  box-shadow: 0 25px 60px rgba(0, 0, 0, 0.55);
}

.chart-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.chart-header div {
  display: grid;
  gap: 3px;
}

.eyebrow {
  color: var(--askme-secondary);
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.chart-header strong {
  color: var(--askme-ink);
  font-size: 14px;
}

.time-drill-controls {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  margin: -4px 0 12px;
  color: var(--askme-muted);
  font-size: 12px;
}

.drill-hint {
  margin-inline-start: 6px;
  opacity: 0.8;
}

.empty-state {
  display: grid;
  min-height: 100%;
  place-items: center;
  color: var(--askme-muted);
  font-size: 13px;
}

.chart-body {
  display: flex;
  flex: 1;
  min-height: 260px;
  width: 100%;
}

.chart-body-fullscreen {
  height: calc(100% - 48px);
}

.apex-chart {
  width: 100%;
  min-height: 260px;
}

.table-wrap {
  width: 100%;
  height: 100%;
  overflow-x: auto;
  max-height: min(55vh, 460px);
}

table {
  width: 100%;
  border-collapse: collapse;
}

th,
td {
  padding: 10px 12px;
  border-bottom: 1px solid color-mix(in oklch, var(--primary) 12%, transparent);
  color: var(--askme-ink);
  font-size: 13px;
  text-align: left;
}

th {
  color: var(--askme-muted);
  font-size: 11px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
</style>
