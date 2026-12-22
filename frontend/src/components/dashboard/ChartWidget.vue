<template>
  <UiSheet
    class="p-4 chart-shell"
    :class="{ 'chart-fill': fill, 'chart-expanded': expanded }"
    rounded="xl"
    border
  >
    <div class="chart-header">
      <div>
        <span class="eyebrow">AskMe Visual</span>
        <strong>{{ chartTypeTitle(shaped.kind) }}</strong>
      </div>
      <div class="flex items-center gap-2">
        <UiChip v-if="hasForecast" size="x-small" color="purple" variant="flat" prepend-icon="mdi-chart-timeline-variant">
          Prévision
        </UiChip>
        <UiChip size="x-small" color="primary" variant="tonal">{{ rows.length }} lignes</UiChip>
        <UiBtn
          v-if="shaped.kind !== 'table'"
          :icon="showTable ? 'mdi-chart-bar' : 'mdi-table'"
          size="x-small"
          variant="text"
          :title="showTable ? 'Afficher le graphique' : 'Afficher les données'"
          @click="toggleTable"
        />
        <slot name="actions" />
        <UiBtn
          :icon="expanded ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'"
          size="x-small"
          variant="text"
          :title="expanded ? 'Réduire' : 'Agrandir'"
          @click="expanded ? emit('close') : (enlarged = true)"
        />
      </div>
    </div>

    <p v-if="reason && !isTable" class="chart-reason">{{ reason }}</p>

    <div v-if="hasTimeHierarchy && !isTable" class="time-drill-controls">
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
        <span>T{{ drillPath.quarter.slice(-1) }}</span>
      </template>
      <UiBtn size="x-small" variant="text" :disabled="allMonths" @click="allMonths = true">Tous les mois</UiBtn>
      <span class="drill-hint">Cliquez une année ou un trimestre pour détailler.</span>
    </div>

    <div ref="bodyEl" class="chart-body">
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

      <dl v-else-if="shaped.kind === 'kpi'" class="kpi-grid">
        <div v-for="item in shaped.kpis" :key="item.label">
          <dt>{{ readable(item.label) }}</dt>
          <dd>{{ fullNumber(item.value) }}</dd>
        </div>
      </dl>

      <!-- Entonnoir et jauge en HTML : ApexCharts y masque les noms d'étapes et coupe la jauge dans un petit widget. -->
      <ol v-else-if="shaped.kind === 'funnel'" class="funnel">
        <li v-for="step in funnelSteps" :key="step.label">
          <span class="funnel-text">
            <span>{{ step.label }}</span>
            <span><strong>{{ fullNumber(step.value) }}</strong> · {{ compactNumber(step.share) }} %</span>
          </span>
          <span class="funnel-bar" :style="{ width: `${step.share}%`, background: mainColor }" />
        </li>
      </ol>

      <figure v-else-if="shaped.kind === 'gauge'" class="gauge">
        <svg viewBox="0 0 200 118" role="img" :aria-label="`${fullNumber(shaped.percent)} %`">
          <path d="M 14 104 A 86 86 0 0 1 186 104" class="gauge-track" />
          <!-- L'arc s'arrête à 100 % ; le chiffre dit le dépassement. -->
          <path
            v-if="shaped.percent"
            d="M 14 104 A 86 86 0 0 1 186 104"
            pathLength="100"
            :stroke="mainColor"
            :stroke-dasharray="gaugeArc"
          />
          <template v-if="shaped.signed">
            <path d="M 100 8 V 28" class="gauge-zero" />
            <text x="4" y="116" class="gauge-scale">-100 %</text>
            <text x="196" y="116" class="gauge-scale gauge-scale-end">+100 %</text>
          </template>
          <text x="100" y="98">{{ shaped.signed && Number(shaped.percent) > 0 ? '+' : '' }}{{ fullNumber(shaped.percent) }} %</text>
        </svg>
        <figcaption>
          <span v-for="item in shaped.kpis" :key="item.label">{{ readable(item.label) }} : {{ fullNumber(item.value) }}</span>
        </figcaption>
      </figure>

      <div
        v-else
        ref="chartEl"
        class="apex-chart"
        :class="{ 'apex-drill': hasTimeHierarchy && activeTimeLevel !== 'month' }"
        :style="{ height: `${plotHeight}px` }"
      />
    </div>

    <!-- La fenêtre sort de la bulle ou du widget : une position fixe y resterait prisonnière (backdrop-filter, transform). -->
    <UiDialog v-if="!expanded" v-model="enlarged" max-width="min(1600px, 96vw)" title="Graphique agrandi">
      <ChartWidget :columns="columns" :rows="rows" :chart-type="chartType" :reason="reason" :colors="colors" :question="question" fill expanded @close="enlarged = false" />
    </UiDialog>
  </UiSheet>
</template>

<script setup lang="ts">
import ApexCharts, { type ApexOptions } from 'apexcharts';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { themeMode } from '../../composables/useAppTheme';
import { asksMonthly, chartTypeTitle, colorOf, HEAT_RAMP, isAdditive, MAIN_COLOR, OTHER_COLOR, PALETTE, shapeChart, timeRole, type ChartType, type Row } from '../../lib/chart';

const props = defineProps<{
  columns: string[];
  rows: Row[];
  chartType: ChartType;
  /** Justification du choix du graphique, donnée par le serveur. */
  reason?: string;
  /** Couleurs choisies, par nom de série ou de part (clés de colorKeys). */
  colors?: Record<string, unknown>;
  /** Le graphique occupe toute la hauteur de son conteneur (widget de tableau de bord, fenêtre agrandie). */
  fill?: boolean;
  /** Affichage dans la fenêtre agrandie. */
  expanded?: boolean;
  /** Question posée : « par mois » ouvre la hiérarchie temporelle sur tous les mois. */
  question?: string;
}>();
const emit = defineEmits<{ close: [] }>();

const isDark = computed(() => themeMode.value === 'dark');
const chartEl = ref<HTMLElement | null>(null);
const bodyEl = ref<HTMLElement | null>(null);
const chartInstanceId = `chart_${Math.random().toString(36).slice(2, 9)}`;
let chart: ApexCharts | null = null;
const chartHeight = ref(320);
const enlarged = ref(false);
const showTable = ref(false);
const drillPath = ref<{ year: string | null; quarter: string | null }>({ year: null, quarter: null });
const allMonths = ref(asksMonthly(props.question));

const compact = new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const compactNumber = (value: unknown) => (Number.isFinite(Number(value)) ? compact.format(Number(value)) : String(value ?? ''));
const fullNumber = (value: unknown) => (value === null || value === undefined ? '—' : full.format(Number(value)));
const readable = (column: string) => column.replace(/_/g, ' ');
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

const chartColumns = computed(() => {
  if (props.columns.length) return props.columns;
  return props.rows[0] ? Object.keys(props.rows[0]) : [];
});

const timeColumns = computed(() => ({
  year: chartColumns.value.find((column) => timeRole(column) === 'year'),
  quarter: chartColumns.value.find((column) => timeRole(column) === 'quarter'),
  month: chartColumns.value.find((column) => timeRole(column) === 'month')
}));

// Le détail année → trimestre → mois additionne les lignes : il n'a pas de sens pour une moyenne ou un taux.
const hasTimeHierarchy = computed(() => {
  const { year, quarter, month } = timeColumns.value;
  return Boolean(year && quarter && month) && chartColumns.value.every((column) => timeRole(column) || isAdditive(column));
});

const activeTimeLevel = computed<'year' | 'quarter' | 'month'>(() =>
  allMonths.value ? 'month' : !drillPath.value.year ? 'year' : !drillPath.value.quarter ? 'quarter' : 'month'
);

const shaped = computed(() => {
  if (!hasTimeHierarchy.value) return shapeChart(chartColumns.value, props.rows, props.chartType);
  const { year, quarter } = timeColumns.value;
  // Tous les mois à la suite (« Jan 2023 », « Fév 2023 »…) : seul le trimestre est retiré.
  if (allMonths.value) return shapeChart(chartColumns.value.filter((column) => column !== quarter), props.rows, props.chartType);
  const level = timeColumns.value[activeTimeLevel.value];
  const rows = props.rows.filter(
    (row) =>
      (!drillPath.value.year || String(row[year!] ?? '') === drillPath.value.year) &&
      (!drillPath.value.quarter || String(row[quarter!] ?? '') === drillPath.value.quarter)
  );
  return shapeChart(chartColumns.value.filter((column) => !timeRole(column) || column === level), rows, props.chartType);
});

const isTable = computed(() => showTable.value || shaped.value.kind === 'table');
const hasForecast = computed(() => shaped.value.forecast.includes(true));

const isBarKind = computed(() => ['bar', 'grouped_bar', 'stacked_bar', 'stacked_bar_100'].includes(shaped.value.kind));
const isStacked = computed(() => ['stacked_bar', 'stacked_bar_100'].includes(shaped.value.kind));

/** Beaucoup de catégories ou de longs libellés : à l'horizontale, le texte se lit sans pencher la tête. */
const isHorizontal = computed(() => {
  const { categories, temporal } = shaped.value;
  return isBarKind.value && !temporal && (categories.length > 8 || (categories.length > 3 && categories.some((label) => label.length > 14)));
});

const plotHeight = computed(() => {
  if (!isHorizontal.value) return chartHeight.value;
  const perCategory = shaped.value.kind === 'grouped_bar' ? Math.max(26, 12 * shaped.value.series.length + 8) : 26;
  return Math.max(chartHeight.value, shaped.value.categories.length * perCategory + 90);
});

const mainColor = computed(() => colorOf(props.colors, MAIN_COLOR, PALETTE[isDark.value ? 'dark' : 'light'][0]));

/** Texte posé sur une couleur : foncé si elle est claire. */
const inkOn = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#111827' : '#ffffff';
};

/** Tiret unique le long de l'arc (0 à 100) : départ à gauche, ou au centre pour une variation. */
const gaugeArc = computed(() => {
  const { percent, signed } = shaped.value;
  const length = Math.min(100, Math.abs(percent ?? 0)) / (signed ? 2 : 1);
  const start = !signed ? 0 : (percent ?? 0) < 0 ? 50 - length : 50;
  return `0 ${start} ${length} 200`;
});

/** Part de chaque étape par rapport à la plus grande, qui est la première sauf étapes numérotées. */
const funnelSteps = computed(() => {
  const { kind, categories, series } = shaped.value;
  if (kind !== 'funnel') return [];
  const values = series[0].data.map(Number);
  const top = Math.max(...values);
  return categories.map((label, index) => ({ label, value: values[index], share: (100 * values[index]) / top }));
});

const toggleTable = () => {
  showTable.value = !showTable.value;
  void renderChart();
};

// Le tracé suit la taille réelle de la zone : fenêtre, panneau latéral replié, widget redimensionné, onglet affiché.
const size = { width: 0, height: 0 };
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
const observer = new ResizeObserver(([entry]) => {
  const { width, height } = entry.contentRect;
  if (!width || (Math.abs(width - size.width) < 4 && (!props.fill || Math.abs(height - size.height) < 4))) return;
  const first = !size.width;
  Object.assign(size, { width, height });
  if (props.fill) chartHeight.value = Math.max(140, Math.floor(height) - 4);
  clearTimeout(resizeTimer);
  if (first) void renderChart();
  else resizeTimer = setTimeout(() => void renderChart(), 120);
});

const rollUpTime = (level: 'year' | 'quarter') => {
  allMonths.value = false;
  if (level === 'year') drillPath.value = { year: null, quarter: null };
  else drillPath.value = { year: drillPath.value.year, quarter: null };
};

const drillDownTime = (dataPointIndex: number) => {
  const value = shaped.value.keys[dataPointIndex]?.[0];
  if (!value) return;
  if (activeTimeLevel.value === 'year') drillPath.value = { year: value, quarter: null };
  else if (activeTimeLevel.value === 'quarter') drillPath.value = { ...drillPath.value, quarter: value };
};

/** Une seule teinte par paliers ; en thème sombre, la valeur forte est la plus claire, pour ressortir sur le fond. */
const heatRanges = () => {
  const chosen = colorOf(props.colors, MAIN_COLOR, '');
  const surface = isDark.value ? '#191919' : '#ffffff';
  const ramp = chosen
    ? [15, 32, 49, 66, 83, 100].map((share) => `color-mix(in srgb, ${chosen} ${share}%, ${surface})`)
    : HEAT_RAMP[isDark.value ? 'dark' : 'light'];
  const values = shaped.value.series.flatMap((item) => item.data).filter((value): value is number => value !== null);
  const low = Math.min(...values);
  const step = (Math.max(...values) - low) / ramp.length || 1;
  return ramp.map((color, index) => {
    const [from, to] = [low + index * step, low + (index + 1) * step];
    return { from, to, color, name: `${compactNumber(from)} – ${compactNumber(to)}` };
  });
};

const buildOptions = (): ApexOptions => {
  const { kind, categories, series, points, xTitle, yTitle } = shaped.value;
  const palette = isDark.value ? PALETTE.dark : PALETTE.light;
  const surface = isDark.value ? '#191919' : '#ffffff';
  const ink = isDark.value ? '#a1a1aa' : '#52606d';
  const fontSize = props.expanded ? '13px' : '11px';
  const text = { colors: ink, fontSize };
  const title = (label: string) => ({ text: readable(label), style: { color: ink, fontSize, fontWeight: 500 } });
  const isLine = kind === 'line';
  const isPie = kind === 'pie';
  const multiple = series.length > 1;
  // Petit widget : la légende des paliers et le total au centre de l'anneau écraseraient le tracé ; l'infobulle les remplace.
  const small = size.width < 360;
  const distributed = hasForecast.value && !multiple && kind === 'bar';

  const common: ApexOptions = {
    chart: {
      id: chartInstanceId,
      background: 'transparent',
      foreColor: ink,
      height: plotHeight.value,
      width: '100%',
      redrawOnParentResize: false,
      redrawOnWindowResize: false,
      toolbar: { show: false },
      zoom: { enabled: false },
      animations: { enabled: !window.matchMedia('(prefers-reduced-motion: reduce)').matches, speed: 250 },
      ...(hasTimeHierarchy.value
        ? {
            // `click` et non `dataPointSelection` : ApexCharts n'émet ce dernier que sur les barres, jamais sur une courbe.
            events: {
              click: (_event, _chartContext, config) => drillDownTime(config?.dataPointIndex ?? -1),
              xAxisLabelClick: (_event, _chartContext, config) => drillDownTime(config.labelIndex)
            }
          }
        : {})
    },
    dataLabels: { enabled: false },
    grid: { borderColor: 'rgba(148, 163, 184, 0.18)', padding: { right: 24 } },
    legend: { show: multiple || isPie, position: 'bottom', labels: { colors: ink } },
    colors: distributed
      ? shaped.value.forecast.map((forecast) => (forecast ? palette[1] : mainColor.value))
      : multiple
        ? series.map((item, index) => (item.other ? OTHER_COLOR : colorOf(props.colors, item.name, palette[index % palette.length])))
        : [mainColor.value],
    tooltip: { theme: isDark.value ? 'dark' : 'light', style: { fontSize: '12px' }, y: { formatter: fullNumber } }
  };

  if (isPie) {
    const slices = categories.map((name, index) => colorOf(props.colors, name, palette[index % palette.length]));
    return {
      ...common,
      chart: { ...common.chart, type: 'donut' },
      colors: slices,
      labels: categories,
      stroke: { width: 2, colors: [surface] },
      // Sous 5 %, l'étiquette déborderait de sa part : la légende et l'infobulle la donnent.
      dataLabels: { enabled: true, style: { colors: slices.map(inkOn) }, formatter: (percent: number) => (percent < 5 ? '' : `${Math.round(percent)} %`), dropShadow: { enabled: false } },
      plotOptions: {
        pie: {
          donut: {
            size: '62%',
            labels: {
              show: !small,
              value: { color: ink, formatter: fullNumber },
              total: {
                show: true,
                label: 'Total',
                color: ink,
                formatter: () => compactNumber(series[0].data.reduce<number>((sum, value) => sum + (value ?? 0), 0))
              }
            }
          }
        }
      },
      series: series[0].data.map((value) => value ?? 0)
    };
  }

  if (kind === 'scatter') {
    return {
      ...common,
      chart: { ...common.chart, type: 'scatter' },
      colors: [mainColor.value],
      markers: { size: 6, strokeColors: surface, strokeWidth: 2 },
      series: [{ name: readable(yTitle), data: points.map(({ x, y }) => ({ x, y })) }],
      tooltip: {
        ...common.tooltip,
        x: {
          formatter: (value: number, context?: { dataPointIndex?: number }) =>
            escapeHtml(`${points[context?.dataPointIndex ?? -1]?.label || ''} — ${readable(xTitle)} : ${fullNumber(value)}`)
        }
      },
      xaxis: { type: 'numeric', title: title(xTitle), labels: { formatter: compactNumber, style: text }, axisBorder: { show: false } },
      yaxis: { title: title(yTitle), labels: { formatter: compactNumber, style: text } }
    };
  }

  if (kind === 'treemap') {
    // Aplats clairs et texte foncé (l'inverse en thème sombre) : les libellés restent lisibles quelle que soit la teinte.
    const tile = (color: string) => `color-mix(in srgb, ${color} 45%, ${surface})`;
    return {
      ...common,
      chart: { ...common.chart, type: 'treemap' },
      colors: (common.colors as string[]).map(tile),
      stroke: { width: 2, colors: [surface] },
      dataLabels: {
        enabled: true,
        style: { colors: [isDark.value ? '#ffffff' : '#111827'], fontSize: props.expanded ? '14px' : '12px', fontWeight: 400 },
        formatter: (label: string | number, context?: { value?: number }) => `${label} : ${compactNumber(context?.value)}`
      },
      grid: { padding: { left: 0, right: 0 } },
      // Texte de taille constante, coupé s'il déborde : la mise à l'échelle le rendrait illisible dans les petites tuiles.
      plotOptions: { treemap: { enableShades: false, borderRadius: 2, dataLabels: { format: 'truncate' } } },
      series: series.map((item) => ({
        name: readable(item.name),
        data: categories.map((x, index) => ({ x, y: item.data[index] ?? 0 })).filter(({ y }) => y > 0)
      }))
    };
  }

  if (kind === 'radar') {
    // ApexCharts réduit le radar selon ses libellés jusqu'à l'effacer : on borne les libellés et on fixe le rayon.
    const glyph = props.expanded ? 8 : 7;
    const longest = Math.max(6, Math.min(24, Math.floor(size.width / 4 / glyph)));
    const branches = categories.map((label) => (label.length > longest ? `${readable(label).slice(0, longest - 1)}…` : readable(label)));
    const labelWidth = glyph * Math.max(...branches.map((label) => label.length)) + 8;
    const radius = Math.max(30, Math.min(size.width / 2 - labelWidth, (plotHeight.value - (multiple ? 50 : 0)) / 2 - 34));
    return {
      ...common,
      chart: { ...common.chart, type: 'radar' },
      fill: { opacity: 0.12 },
      stroke: { width: 2 },
      markers: { size: small ? 2 : 4, strokeWidth: small ? 0 : 2, strokeColors: surface },
      grid: { padding: { left: 0, right: 0 } },
      plotOptions: { radar: { size: radius, polygons: { strokeColors: 'rgba(148, 163, 184, 0.35)', connectorColors: 'rgba(148, 163, 184, 0.35)', fill: { colors: ['transparent'] } } } },
      series: series.map((item) => ({ name: readable(item.name), data: item.data.map((value) => value ?? 0) })),
      tooltip: {
        ...common.tooltip,
        x: { formatter: (_value: number, context?: { dataPointIndex?: number }) => escapeHtml(readable(categories[context?.dataPointIndex ?? -1] ?? '')) }
      },
      xaxis: { categories: branches, labels: { style: { colors: categories.map(() => ink), fontSize } } },
      yaxis: { show: !small, min: 0, tickAmount: 4, labels: { formatter: compactNumber, style: text } }
    };
  }

  const values = { formatter: kind === 'stacked_bar_100' ? (value: unknown) => `${Math.round(Number(value))} %` : compactNumber, style: text };
  const labels = { rotate: -35, trim: !shaped.value.temporal, hideOverlappingLabels: true, style: text };
  // ApexCharts échoue sur un titre « undefined » : la clé est absente s'il n'y a rien à nommer.
  const measureTitle = yTitle ? { title: title(kind === 'stacked_bar_100' ? `Part de ${yTitle}` : yTitle) } : {};
  const named = series.map((item) => ({ name: readable(item.name), data: item.data }));

  if (kind === 'heatmap') {
    return {
      ...common,
      chart: { ...common.chart, type: 'heatmap' },
      colors: [palette[0]],
      legend: { ...common.legend, show: !small },
      stroke: { width: 2, colors: [surface] },
      plotOptions: { heatmap: { radius: 2, enableShades: false, colorScale: { ranges: heatRanges() } } },
      // ApexCharts dessine la première série en bas : on inverse pour lire la plus importante en haut.
      series: named.reverse(),
      xaxis: { categories, labels, axisBorder: { show: false }, axisTicks: { show: false } },
      yaxis: { labels: { style: text } }
    };
  }

  const apexType = isLine ? 'line' : kind === 'area' ? 'area' : 'bar';
  return {
    ...common,
    chart: {
      ...common.chart,
      type: apexType,
      stacked: isStacked.value || (kind === 'area' && multiple),
      ...(kind === 'stacked_bar_100' ? { stackType: '100%' as const } : {})
    },
    fill: { type: 'solid', opacity: 1 },
    stroke: apexType === 'bar'
      ? { show: true, width: isStacked.value ? 1 : 2, colors: [isStacked.value ? surface : 'transparent'] }
      : { curve: 'straight', width: 2, ...(kind === 'area' && multiple ? { colors: [surface] } : {}) },
    markers: { size: isLine && categories.length <= 24 ? 4 : 0, strokeColors: surface, hover: { size: 7 } },
    legend: { ...common.legend, show: multiple },
    tooltip: { ...common.tooltip, shared: multiple, intersect: !multiple && apexType === 'bar' },
    plotOptions: {
      bar: {
        borderRadius: 4,
        borderRadiusApplication: 'end',
        borderRadiusWhenStacked: 'last',
        distributed,
        horizontal: isHorizontal.value,
        columnWidth: categories.length > 8 ? '70%' : '50%',
        barHeight: '72%'
      }
    },
    series: named,
    xaxis: {
      categories,
      labels: isHorizontal.value ? values : labels,
      ...(isHorizontal.value ? measureTitle : {}),
      axisBorder: { show: false },
      axisTicks: { show: false }
    },
    yaxis: isHorizontal.value
      ? { labels: { style: text, maxWidth: props.expanded ? 320 : 200 } }
      : { labels: values, ...measureTitle }
  };
};

const renderChart = async () => {
  await nextTick();
  // Always destroy cleanly before rendering to eliminate ApexCharts SVG wipe-out bugs
  if (chart) {
    chart.destroy();
    chart = null;
  }
  if (!chartEl.value || isTable.value || ['kpi', 'funnel', 'gauge'].includes(shaped.value.kind)) return;
  chartEl.value.innerHTML = '';

  const nextChart = new ApexCharts(chartEl.value, buildOptions());
  try {
    await nextChart.render();
    chart = nextChart;
  } catch (err) {
    chart = null;
    if (chartEl.value) chartEl.value.innerHTML = '';
    console.warn('[ChartWidget] Erreur lors du rendu ApexCharts :', err);
  }
};

onMounted(() => {
  if (bodyEl.value) observer.observe(bodyEl.value);
});

watch(
  () => chartColumns.value.join('|'),
  () => {
    drillPath.value = { year: null, quarter: null };
  }
);

watch([() => JSON.stringify([shaped.value, props.colors]), isDark], () => void renderChart());

onBeforeUnmount(() => {
  observer.disconnect();
  clearTimeout(resizeTimer);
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

.chart-shell.chart-expanded {
  height: 88svh;
  padding: 20px 24px;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}

.chart-expanded .chart-header strong {
  font-size: 18px;
}

.chart-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.chart-header > div:first-child {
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

.chart-reason {
  margin: -8px 0 12px;
  color: var(--askme-muted);
  font-size: 12px;
}

.kpi-grid {
  display: grid;
  width: 100%;
  align-content: center;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 24px;
}

.kpi-grid dt {
  color: var(--askme-muted);
  font-size: 13px;
}

.kpi-grid dd {
  margin: 4px 0 0;
  color: var(--askme-ink);
  font-size: 34px;
  font-weight: 650;
  line-height: 1.1;
}

.funnel {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 10px;
  margin: auto 0;
  padding: 0;
  list-style: none;
  color: var(--askme-muted);
  font-size: 12px;
}

.funnel li {
  display: grid;
  gap: 4px;
}

.funnel-text {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 12px;
}

.funnel-text strong {
  color: var(--askme-ink);
}

.funnel-bar {
  height: 18px;
  min-width: 2px;
  margin-inline: auto;
  border-radius: 4px;
}

.gauge {
  display: flex;
  width: 100%;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin: 0;
}

.gauge svg {
  width: min(100%, 360px);
  min-height: 60px;
}

.gauge path {
  fill: none;
  stroke-width: 16;
}

.gauge .gauge-track {
  stroke: color-mix(in oklch, var(--askme-muted) 22%, transparent);
}

.gauge text {
  fill: var(--askme-ink);
  font-size: 30px;
  font-weight: 650;
  text-anchor: middle;
}

.gauge .gauge-zero {
  stroke: var(--askme-ink);
  stroke-width: 1.5;
}

.gauge .gauge-scale {
  fill: var(--askme-muted);
  font-size: 9px;
  font-weight: 400;
  text-anchor: start;
}

.gauge .gauge-scale-end {
  text-anchor: end;
}

.gauge figcaption {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0 14px;
  color: var(--askme-muted);
  font-size: 12px;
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
  overflow-y: auto;
}

.chart-fill .chart-body {
  min-height: 0;
}

/* ApexCharts impose un min-height plus grand que la zone : un ascenseur apparaît, la largeur change, le graphique se
   redessine, l'ascenseur disparaît… La hauteur calculée par plotHeight fait donc foi. */
.apex-chart {
  width: 100%;
  min-height: 0 !important;
  overflow: hidden;
}

.apex-drill {
  cursor: pointer;
}

.table-wrap {
  width: 100%;
  height: 100%;
  overflow-x: auto;
  max-height: min(55vh, 460px);
}

.chart-fill .table-wrap {
  max-height: none;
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
