/**
 * Visualization Resolver — deterministic chart resolution from a validated
 * QueryContract (see docs/single-aggregate-query-spec.md, section 7).
 *
 * Domain-generic: reads only contract structure (shape, dimension roles,
 * aggregate semantics, declared cardinalities). No column-name heuristics.
 */

import {
  AGGREGATE_RULES,
  DEFAULT_TOP_N,
  MULTI_SERIES_MAX_CARDINALITY,
  SERIES_TOPN_TRIGGER_CARDINALITY,
  dimensionAlias,
  metricAlias,
  type ContractMetric,
  type ContractDimension,
  type NumberFormat,
  type SemanticLayerLike,
  type ShapedQueryContract
} from './query-contract';

export type ChartComponent =
  | 'kpi'
  | 'bar'
  | 'line'
  | 'stacked_bar'
  | 'grouped_bar'
  | 'heatmap'
  | 'table';

export interface VisualizationSpec {
  component: ChartComponent;
  title: string;
  valueColumn: string;
  labelColumn?: string;
  seriesColumn?: string;
  numberFormat: NumberFormat;
  sortDirection: 'asc' | 'desc';
  topN?: number;
  temporalGrain?: 'year' | 'quarter' | 'month' | 'day';
  additiveWarning?: boolean;
}

/* ------------------------------------------------------------------ */
/* Title templates — parameterized by declared business names only      */
/* ------------------------------------------------------------------ */

const TITLE_TEMPLATES: Record<string, (metricLabel: string, dimensionLabel: string | undefined) => string> = {
  sum: (m, d) => (d ? `Total ${m} par ${d}` : `Total ${m}`),
  avg: (m, d) => (d ? `${m} moyenne par ${d}` : `${m} moyenne`),
  count: (m, d) => (d ? `Nombre de ${m} par ${d}` : `Nombre de ${m}`),
  count_distinct: (m, d) => (d ? `Nombre de ${m} distinctes par ${d}` : `Nombre de ${m} distinctes`),
  min: (m, d) => (d ? `${m} minimale par ${d}` : `${m} minimale`),
  max: (m, d) => (d ? `${m} maximale par ${d}` : `${m} maximale`),
  ratio: (m, d) => (d ? `${m} par ${d}` : m)
};

function metricLabel(
  metric: ContractMetric,
  layer: SemanticLayerLike
): string {
  if (metric.source === 'kpi') {
    const kpi = (layer.kpis || []).find(
      (candidate) => candidate.name.toLowerCase() === metric.technicalName.toLowerCase()
    );
    return kpi?.name || metric.technicalName;
  }
  for (const table of layer.tables || []) {
    for (const column of table.columns || []) {
      if (column.technicalName === metric.technicalName) {
        return column.businessName || column.technicalName;
      }
    }
  }
  return metric.technicalName;
}

function dimensionLabel(
  dimension: ContractDimension,
  layer: SemanticLayerLike
): string {
  for (const table of layer.tables || []) {
    for (const column of table.columns || []) {
      if (column.technicalName === dimension.technicalName) {
        return column.businessName || column.technicalName;
      }
    }
  }
  return dimension.technicalName;
}

/* ------------------------------------------------------------------ */
/* Alias helpers (single source of truth: query-contract aliases)      */
/* ------------------------------------------------------------------ */

function dimensionCardinality(
  layer: SemanticLayerLike,
  dimension: ContractDimension
): number {
  const declared = (layer as { columnCardinality?: Record<string, number> }).columnCardinality;
  if (typeof dimension.cardinalityEstimate === 'number') return dimension.cardinalityEstimate;
  const fromLayer = declared?.[dimension.technicalName];
  return typeof fromLayer === 'number' ? fromLayer : MULTI_SERIES_MAX_CARDINALITY;
}

/* ------------------------------------------------------------------ */
/* Resolver (spec section 7.1 rules, evaluated in order)                */
/* ------------------------------------------------------------------ */

export function resolveVisualization(
  contract: ShapedQueryContract,
  layer: SemanticLayerLike
): VisualizationSpec {
  const dims = contract.dimensions || [];
  const rule = AGGREGATE_RULES[contract.metric.agg];
  const numberFormat: NumberFormat =
    contract.metric.formatting || rule?.defaultFormatting || 'number';
  const mLabel = metricLabel(contract.metric, layer);
  const valueColumn = metricAlias(contract.metric);
  const additiveWarning = rule ? !rule.additive && dims.length >= 2 : false;

  const baseSpec = (component: ChartComponent, extra: Partial<VisualizationSpec> = {}): VisualizationSpec => ({
    component,
    title: TITLE_TEMPLATES[contract.metric.agg]?.(mLabel, dims[0] ? dimensionLabel(dims[0], layer) : undefined) || mLabel,
    valueColumn,
    numberFormat,
    sortDirection: contract.metric.agg === 'avg' || contract.metric.agg === 'sum' ? 'desc' : 'asc',
    additiveWarning,
    ...extra
  });

  // Rule 1: scalar -> KPI
  if (contract.shape === 'scalar') {
    return baseSpec('kpi');
  }

  // Rules 2-3: series
  if (contract.shape === 'series') {
    const dim = dims[0];
    const labelColumn = dimensionAlias(dim);
    if (dim.role === 'temporal') {
      return baseSpec('line', {
        labelColumn,
        temporalGrain: dim.temporalGrain,
        sortDirection: 'asc'
      });
    }
    const cardinality = dimensionCardinality(layer, dim);
    const applyTopN = cardinality > SERIES_TOPN_TRIGGER_CARDINALITY || Boolean(dim.limitTop);
    return baseSpec('bar', {
      labelColumn,
      topN: dim.limitTop || (applyTopN ? DEFAULT_TOP_N : undefined)
    });
  }

  // Rules 4-6: matrix
  const temporal = dims.find((d) => d.role === 'temporal');
  const labelDim = temporal || dims[0];
  const seriesDim = dims.find((d) => d !== labelDim);

  if (dims.length >= 3) {
    return baseSpec('table');
  }

  if (temporal) {
    const seriesCardinality = seriesDim ? dimensionCardinality(layer, seriesDim) : 0;
    const labelColumn = dimensionAlias(labelDim);
    const seriesColumn = seriesDim ? dimensionAlias(seriesDim) : undefined;
    if (seriesCardinality <= MULTI_SERIES_MAX_CARDINALITY) {
      return baseSpec('line', {
        labelColumn,
        seriesColumn,
        temporalGrain: temporal.temporalGrain,
        sortDirection: 'asc'
      });
    }
    return baseSpec('grouped_bar', {
      labelColumn,
      seriesColumn,
      temporalGrain: temporal.temporalGrain,
      topN: DEFAULT_TOP_N
    });
  }

  const cardinalities = dims.map((d) => dimensionCardinality(layer, d));
  const compact = cardinalities.every((c) => c <= MULTI_SERIES_MAX_CARDINALITY);
  const first = dims[0];
  const second = dims[1];
  if (compact) {
    return baseSpec('stacked_bar', {
      labelColumn: dimensionAlias(first),
      seriesColumn: dimensionAlias(second)
    });
  }
  const continuousMeasure = contract.metric.agg === 'avg' || contract.metric.agg === 'sum';
  if (continuousMeasure) {
    return baseSpec('heatmap', {
      labelColumn: dimensionAlias(first),
      seriesColumn: dimensionAlias(second)
    });
  }
  return baseSpec('table');
}
