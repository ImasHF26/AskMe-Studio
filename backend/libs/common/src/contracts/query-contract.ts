/**
 * QueryContract — deterministic single-aggregate query contract.
 *
 * Domain-generic by construction (see docs/single-aggregate-query-spec.md):
 * every decision reads only declared semantic metadata (semanticType, dataType,
 * formatting, cardinality estimates, relationships). No business vocabulary is
 * encoded here.
 */

export type AggregationFn = 'sum' | 'avg' | 'count' | 'count_distinct' | 'min' | 'max' | 'ratio';
export type DimensionRole = 'categorical' | 'temporal';
export type ResultShape = 'scalar' | 'series' | 'matrix';
export type NumberFormat = 'currency' | 'number' | 'percent' | 'integer';
export type TemporalGrain = 'year' | 'quarter' | 'month' | 'day';
export type FilterOperator = 'eq' | 'neq' | 'in' | 'gt' | 'lt' | 'between' | 'like';

export interface ContractMetric {
  source: 'column' | 'kpi';
  technicalName: string;
  agg: AggregationFn;
  formatting?: NumberFormat;
  tableTechnicalName?: string;
}

export interface ContractDimension {
  technicalName: string;
  role: DimensionRole;
  tableTechnicalName?: string;
  temporalGrain?: TemporalGrain;
  sort?: 'asc' | 'desc';
  limitTop?: number;
  cardinalityEstimate?: number;
}

export interface ContractFilter {
  technicalName: string;
  operator: FilterOperator;
  value: unknown;
  tableTechnicalName?: string;
}

export interface QueryContract {
  traceId: string;
  datasourceId: string;
  metric: ContractMetric;
  dimensions: ContractDimension[];
  filters?: ContractFilter[];
  rowLimit?: number;
}

export interface ShapedQueryContract extends QueryContract {
  shape: ResultShape;
}

/* ------------------------------------------------------------------ */
/* Minimal semantic layer shape (structural typing over any provider) */
/* ------------------------------------------------------------------ */

export interface LayerColumnLike {
  technicalName: string;
  businessName?: string;
  semanticType?: string;
  dataType?: string;
}

export interface LayerTableLike {
  technicalName: string;
  businessName?: string;
  columns?: LayerColumnLike[];
}

export interface LayerRelationshipLike {
  fromTableTechnicalName: string;
  fromColumnTechnicalName: string;
  toTableTechnicalName: string;
  toColumnTechnicalName: string;
}

export interface LayerKpiLike {
  name: string;
  sqlFormula?: string;
  formatting?: string;
}

export interface SemanticLayerLike {
  tables: LayerTableLike[];
  relationships?: LayerRelationshipLike[];
  kpis?: LayerKpiLike[];
  columnCardinality?: Record<string, number>;
}

export interface ResolvedColumnRef {
  tableTechnicalName: string;
  columnTechnicalName: string;
  businessName: string;
  semanticType: string;
  dataType: string;
}

export function findColumnRefs(
  layer: SemanticLayerLike,
  technicalName: string,
  tableTechnicalName?: string
): ResolvedColumnRef[] {
  const refs: ResolvedColumnRef[] = [];
  for (const table of layer.tables || []) {
    if (tableTechnicalName && table.technicalName !== tableTechnicalName) continue;
    for (const column of table.columns || []) {
      if (column.technicalName !== technicalName) continue;
      refs.push({
        tableTechnicalName: table.technicalName,
        columnTechnicalName: column.technicalName,
        businessName: column.businessName || column.technicalName,
        semanticType: column.semanticType || 'unknown',
        dataType: column.dataType || 'unknown'
      });
    }
  }
  return refs;
}

/* ------------------------------------------------------------------ */
/* Aggregate semantics (spec section 6.2)                             */
/* ------------------------------------------------------------------ */

export interface AggregateRule {
  sqlToken: 'SUM' | 'AVG' | 'COUNT' | 'COUNT DISTINCT' | 'MIN' | 'MAX' | 'FORMULA';
  numericOnly: boolean;
  allowedSemanticTargets: 'any' | string[];
  defaultFormatting: NumberFormat;
  additive: boolean;
}

export const AGGREGATE_RULES: Record<AggregationFn, AggregateRule> = {
  sum: {
    sqlToken: 'SUM',
    numericOnly: true,
    allowedSemanticTargets: ['measure'],
    defaultFormatting: 'number',
    additive: true
  },
  avg: {
    sqlToken: 'AVG',
    numericOnly: true,
    allowedSemanticTargets: ['measure'],
    defaultFormatting: 'number',
    additive: false
  },
  count: {
    sqlToken: 'COUNT',
    numericOnly: false,
    allowedSemanticTargets: 'any',
    defaultFormatting: 'integer',
    additive: true
  },
  count_distinct: {
    sqlToken: 'COUNT DISTINCT',
    numericOnly: false,
    allowedSemanticTargets: ['identifier', 'dimension', 'attribute'],
    defaultFormatting: 'integer',
    additive: false
  },
  min: {
    sqlToken: 'MIN',
    numericOnly: false,
    allowedSemanticTargets: ['measure', 'date', 'technical_date', 'attribute'],
    defaultFormatting: 'number',
    additive: true
  },
  max: {
    sqlToken: 'MAX',
    numericOnly: false,
    allowedSemanticTargets: ['measure', 'date', 'technical_date', 'attribute'],
    defaultFormatting: 'number',
    additive: true
  },
  ratio: {
    sqlToken: 'FORMULA',
    numericOnly: true,
    allowedSemanticTargets: ['kpi'],
    defaultFormatting: 'percent',
    additive: false
  }
};

const DIMENSION_LIKE_SEMANTIC_TYPES = ['dimension', 'attribute', 'date', 'technical_date', 'boolean_flag'];
const DATE_LIKE_SEMANTIC_TYPES = ['date', 'technical_date'];

const NUMERIC_DATA_TYPE_PATTERN = /(numeric|number|decimal|int|float|double|money|currency)/i;
const DATE_DATA_TYPE_PATTERN = /(date|time|timestamp)/i;

export function isNumericDataType(dataType: string): boolean {
  return NUMERIC_DATA_TYPE_PATTERN.test(dataType || '');
}

export function isDateLikeColumn(ref: ResolvedColumnRef): boolean {
  if (DATE_LIKE_SEMANTIC_TYPES.includes(ref.semanticType)) return true;
  return DATE_DATA_TYPE_PATTERN.test(ref.dataType || '');
}

export function isDimensionLikeColumn(ref: ResolvedColumnRef): boolean {
  return DIMENSION_LIKE_SEMANTIC_TYPES.includes(ref.semanticType);
}

/* ------------------------------------------------------------------ */
/* Tunables (spec VAL-007 and resolver defaults)                       */
/* ------------------------------------------------------------------ */

export const DEFAULT_CARDINALITY_LIMIT = 200;
export const DEFAULT_TOP_N = 10;
export const SERIES_TOPN_TRIGGER_CARDINALITY = 12;
export const MULTI_SERIES_MAX_CARDINALITY = 8;
export const DEFAULT_ROW_LIMIT = 500;

/* ------------------------------------------------------------------ */
/* Shape derivation (spec section 6.3) — the central mechanism        */
/* ------------------------------------------------------------------ */

export function deriveShape(dimensions: Array<Pick<ContractDimension, 'technicalName'>>): ResultShape {
  if (!dimensions || dimensions.length === 0) return 'scalar';
  if (dimensions.length === 1) return 'series';
  return 'matrix';
}

/* ------------------------------------------------------------------ */
/* Naming helpers (aliases are derived, never business-specific)       */
/* ------------------------------------------------------------------ */

const NAME_SUFFIXES = ['_id', '_date', '_at', '_sk'];

export function baseColumnName(technicalName: string): string {
  const normalized = (technicalName || '').toLowerCase();
  for (const suffix of NAME_SUFFIXES) {
    if (normalized.endsWith(suffix) && normalized.length > suffix.length) {
      return normalized.slice(0, normalized.length - suffix.length);
    }
  }
  return normalized;
}

const METRIC_ALIAS_PREFIX: Record<Exclude<AggregationFn, 'ratio'>, string> = {
  sum: 'total',
  avg: 'avg',
  count: 'total',
  count_distinct: 'distinct',
  min: 'min',
  max: 'max'
};

export function metricAlias(metric: ContractMetric): string {
  if (metric.source === 'kpi') {
    return (metric.technicalName || 'kpi')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }
  if (metric.agg === 'ratio') return 'ratio_value';
  const base = baseColumnName(metric.technicalName);
  if (metric.agg === 'count' || metric.agg === 'count_distinct') {
    // count entities: use the plural form of the base name, unless it already ends with 's'.
    const plural = base.endsWith('s') ? base : `${base}s`;
    return `${METRIC_ALIAS_PREFIX[metric.agg]}_${plural}`;
  }
  // sum, avg, min, max: keep the base singular.
  return `${METRIC_ALIAS_PREFIX[metric.agg]}_${base}`;
}

export function dimensionAlias(dimension: ContractDimension): string {
  if (dimension.role === 'temporal' && dimension.temporalGrain) {
    return `${baseColumnName(dimension.technicalName)}_${dimension.temporalGrain}`;
  }
  return dimension.technicalName;
}

/* ------------------------------------------------------------------ */
/* Validation (spec section 6.4)                                      */
/* ------------------------------------------------------------------ */

export type ContractIssueCode =
  | 'Q-ERR-001'
  | 'Q-ERR-002'
  | 'Q-ERR-003'
  | 'Q-ERR-004'
  | 'Q-ERR-005'
  | 'Q-WARN-001'
  | 'Q-WARN-002'
  | 'Q-WARN-003'
  | 'Q-WARN-004'
  | 'Q-WARN-005';

export interface ContractIssue {
  code: ContractIssueCode;
  message: string;
}

export interface ContractValidation {
  ok: boolean;
  errors: ContractIssue[];
  warnings: ContractIssue[];
  contract: ShapedQueryContract;
}

function dimensionCardinality(
  layer: SemanticLayerLike,
  dimension: ContractDimension
): number {
  if (typeof dimension.cardinalityEstimate === 'number') return dimension.cardinalityEstimate;
  const fromLayer = layer.columnCardinality?.[dimension.technicalName];
  return typeof fromLayer === 'number' ? fromLayer : MULTI_SERIES_MAX_CARDINALITY;
}

export function collectContractWarnings(
  contract: QueryContract,
  layer: SemanticLayerLike
): ContractIssue[] {
  const warnings: ContractIssue[] = [];
  const dims = contract.dimensions || [];

  for (const dimension of dims) {
    const cardinality = dimensionCardinality(layer, dimension);
    if (cardinality > DEFAULT_CARDINALITY_LIMIT && !dimension.limitTop) {
      warnings.push({
        code: 'Q-WARN-003',
        message: `La dimension « ${dimension.technicalName} » comporte trop de valeurs ; seules les ${DEFAULT_TOP_N} premières sont affichées.`
      });
    }
  }

  if (dims.length >= 3) {
    warnings.push({
      code: 'Q-WARN-004',
      message: 'Trop de niveaux de découpe pour un graphique ; résultat affiché en tableau.'
    });
  }

  const rule = AGGREGATE_RULES[contract.metric.agg];
  if (!rule?.additive && dims.length >= 2) {
    warnings.push({
      code: 'Q-WARN-005',
      message:
        'Ce calcul (comptage distinct / moyenne / ratio) n’est pas additif : la somme des groupes ne correspond pas au total global.'
    });
  }

  return warnings;
}

export function validateContract(contract: QueryContract, layer: SemanticLayerLike): ContractValidation {
  const errors: ContractIssue[] = [];
  const metric = contract.metric;

  let metricRef: ResolvedColumnRef | null = null;

  if (metric.source === 'kpi') {
    const kpi = (layer.kpis || []).find(
      (candidate) => candidate.name.toLowerCase() === metric.technicalName.toLowerCase()
    );
    if (!kpi) {
      errors.push({
        code: 'Q-ERR-004',
        message: 'Le KPI demandé est mal défini ou introuvable dans la couche sémantique.'
      });
    }
    if (metric.agg !== 'ratio') {
      errors.push({
        code: 'Q-ERR-004',
        message: 'Un agrégat de source KPI doit utiliser la fonction ratio.'
      });
    }
  } else {
    const refs = findColumnRefs(layer, metric.technicalName, metric.tableTechnicalName);
    if (refs.length === 0) {
      errors.push({
        code: 'Q-ERR-001',
        message: 'Cette question ne peut pas être répondue avec les données disponibles : mesure inconnue.'
      });
    } else if (refs.length > 1) {
      errors.push({
        code: 'Q-ERR-001',
        message: `La mesure « ${metric.technicalName} » existe dans plusieurs tables ; précisez la table.`
      });
    } else {
      metricRef = refs[0];
    }
  }

  if (metricRef) {
    const rule = AGGREGATE_RULES[metric.agg];
    if (!rule) {
      errors.push({ code: 'Q-ERR-003', message: 'Fonction d’agrégation inconnue.' });
    } else {
      if (rule.numericOnly && !isNumericDataType(metricRef.dataType)) {
        errors.push({
          code: 'Q-ERR-003',
          message: 'Impossible de calculer une somme/moyenne sur une colonne non numérique.'
        });
      }
      if (rule.allowedSemanticTargets !== 'any') {
        const targets =
          metric.agg === 'ratio' ? ['kpi'] : rule.allowedSemanticTargets;
        if (!targets.includes(metricRef.semanticType)) {
          errors.push({
            code: 'Q-ERR-003',
            message: `L’agrégat ${metric.agg} n’est pas autorisé sur une colonne de type ${metricRef.semanticType}.`
          });
        }
      }
    }
  }

  // Valeurs injectées telles quelles dans le SQL par sql-builder : elles doivent être bornées ici.
  const isBoundedInt = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= DEFAULT_ROW_LIMIT;
  if (contract.rowLimit !== undefined && !isBoundedInt(contract.rowLimit)) {
    errors.push({ code: 'Q-ERR-003', message: `La limite de lignes doit être un entier entre 1 et ${DEFAULT_ROW_LIMIT}.` });
  }
  for (const dimension of contract.dimensions || []) {
    if (dimension.limitTop !== undefined && !isBoundedInt(dimension.limitTop)) {
      errors.push({ code: 'Q-ERR-003', message: `Le « top N » doit être un entier entre 1 et ${DEFAULT_ROW_LIMIT}.` });
    }
    if (dimension.temporalGrain !== undefined && !['year', 'quarter', 'month', 'day'].includes(dimension.temporalGrain)) {
      errors.push({ code: 'Q-ERR-002', message: `Granularité temporelle inconnue : ${String(dimension.temporalGrain)}.` });
    }
  }
  if (metric.source === 'kpi') {
    const formula = (layer.kpis || []).find((candidate) => candidate.name.toLowerCase() === metric.technicalName.toLowerCase())?.sqlFormula || '';
    if (/;|--|\/\*|\(\s*select\b/i.test(formula)) {
      errors.push({ code: 'Q-ERR-004', message: 'La formule du KPI contient une construction SQL interdite.' });
    }
  }

  for (const dimension of contract.dimensions || []) {
    const refs = findColumnRefs(layer, dimension.technicalName, dimension.tableTechnicalName);
    if (refs.length === 0) {
      errors.push({
        code: 'Q-ERR-002',
        message: `La découpe demandée « ${dimension.technicalName} » n’existe pas dans ce jeu de données.`
      });
      continue;
    }
    if (refs.length > 1) {
      errors.push({
        code: 'Q-ERR-002',
        message: `La dimension « ${dimension.technicalName} » est ambiguë ; précisez la table.`
      });
      continue;
    }
    const ref = refs[0];
    if (!isDimensionLikeColumn(ref)) {
      errors.push({
        code: 'Q-ERR-002',
        message: `La colonne « ${dimension.technicalName} » n’est pas utilisable comme dimension.`
      });
      continue;
    }
    if (dimension.role === 'temporal' && !isDateLikeColumn(ref)) {
      errors.push({
        code: 'Q-ERR-002',
        message: `La dimension « ${dimension.technicalName} » n’est pas temporelle.`
      });
    }
    if (dimension.role === 'categorical' && isDateLikeColumn(ref)) {
      errors.push({
        code: 'Q-ERR-002',
        message: `La dimension « ${dimension.technicalName} » est temporelle ; le rôle catégoriel est incohérent.`
      });
    }
  }

  const warnings = collectContractWarnings(contract, layer);

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    contract: {
      ...contract,
      dimensions: contract.dimensions || [],
      filters: contract.filters || [],
      shape: deriveShape(contract.dimensions || [])
    }
  };
}
