/**
 * SQL Builder — deterministic single-aggregate SELECT generation from a
 * validated QueryContract (see docs/single-aggregate-query-spec.md).
 *
 * Domain-generic: identifiers come only from validated semantic references.
 * Read-only by construction: SELECT ... FROM ... JOIN ... WHERE ... GROUP BY
 * ... ORDER BY ... LIMIT. Filter values are emitted as $n placeholders.
 */

import {
  AGGREGATE_RULES,
  DEFAULT_ROW_LIMIT,
  dimensionAlias,
  metricAlias,
  type ContractFilter,
  type SemanticLayerLike,
  type ShapedQueryContract
} from './query-contract';

export interface BuiltSql {
  sql: string;
  parameters: unknown[];
}

interface ResolvedColumn {
  tableTechnicalName: string;
  columnTechnicalName: string;
  dataType: string;
  semanticType: string;
}

interface JoinStep {
  table: string;   // table being joined
  leftColumn: string;   // column in the already-joined table
  rightColumn: string;   // column in the joined table
}

function quoteIdentifier(name: string): string {
  return `"${(name || '').replace(/"/g, '""')}"`;
}

function quoteQualified(name: string): string {
  return name.split('.').map(quoteIdentifier).join('.');
}

const ALLOWED_GRAINS = new Set(['year', 'quarter', 'month', 'day']);
const MAX_ROW_LIMIT = 500;

function resolveColumn(
  layer: SemanticLayerLike,
  technicalName: string,
  tableTechnicalName?: string
): ResolvedColumn | null {
  for (const table of layer.tables || []) {
    if (tableTechnicalName && table.technicalName !== tableTechnicalName) continue;
    for (const column of table.columns || []) {
      if (column.technicalName === technicalName) {
        return {
          tableTechnicalName: table.technicalName,
          columnTechnicalName: column.technicalName,
          dataType: column.dataType || 'unknown',
          semanticType: column.semanticType || 'unknown'
        };
      }
    }
  }
  return null;
}

/** BFS over declared relationships (undirected) from the root table. */
function resolveJoinPath(
  layer: SemanticLayerLike,
  rootTable: string,
  targetTable: string
): JoinStep[] | null {
  if (rootTable === targetTable) return [];
  const adjacency = new Map<string, JoinStep[]>();
  const addEdge = (a: string, ac: string, b: string, bc: string) => {
    if (!adjacency.has(a)) adjacency.set(a, []);
    adjacency.get(a)!.push({ table: b, leftColumn: ac, rightColumn: bc });
    // Undirected mirror: joining b to a uses bc on a-side.
    if (!adjacency.has(b)) adjacency.set(b, []);
    adjacency.get(b)!.push({ table: a, leftColumn: bc, rightColumn: ac });
  };
  for (const rel of layer.relationships || []) {
    addEdge(
      rel.fromTableTechnicalName,
      rel.fromColumnTechnicalName,
      rel.toTableTechnicalName,
      rel.toColumnTechnicalName
    );
  }
  const queue: Array<{ table: string; path: JoinStep[] }> = [{ table: rootTable, path: [] }];
  const visited = new Set<string>([rootTable]);
  while (queue.length) {
    const current = queue.shift()!;
    for (const step of adjacency.get(current.table) || []) {
      if (visited.has(step.table)) continue;
      const path = [...current.path, step];
      if (step.table === targetTable) return path;
      visited.add(step.table);
      queue.push({ table: step.table, path });
    }
  }
  return null;
}

function temporalExpr(columnRef: string, grain: string): string {
  const g = String(grain || 'month').toLowerCase();
  if (!ALLOWED_GRAINS.has(g)) {
    throw new Error(`Granularité temporelle invalide : ${grain}`);
  }
  return `DATE_TRUNC('${g}', ${columnRef})`;
}

function renderFilter(
  filter: ContractFilter,
  layer: SemanticLayerLike,
  parameters: unknown[]
): string | null {
  const ref = resolveColumn(layer, filter.technicalName, filter.tableTechnicalName);
  if (!ref) return null;
  const columnRef = `${quoteQualified(ref.tableTechnicalName)}.${quoteIdentifier(ref.columnTechnicalName)}`;
  const pushParam = (value: unknown): string => {
    parameters.push(value);
    return `$${parameters.length}`;
  };
  switch (filter.operator) {
    case 'eq':
      return `${columnRef} = ${pushParam(filter.value)}`;
    case 'neq':
      return `${columnRef} <> ${pushParam(filter.value)}`;
    case 'in':
      return `${columnRef} = ANY(${pushParam(filter.value)})`;
    case 'gt':
      return `${columnRef} > ${pushParam(filter.value)}`;
    case 'lt':
      return `${columnRef} < ${pushParam(filter.value)}`;
    case 'like': {
      const escaped = String(filter.value).replace(/[\\%_]/g, (c) => `\\${c}`);
      return `${columnRef} ILIKE ${pushParam(`%${escaped}%`)}`;
    }
    case 'between': {
      const range = Array.isArray(filter.value) ? filter.value : [null, null];
      return `${columnRef} BETWEEN ${pushParam(range[0])} AND ${pushParam(range[1])}`;
    }
    default:
      return null;
  }
}

export function buildSql(contract: ShapedQueryContract, layer: SemanticLayerLike): BuiltSql {
  const parameters: unknown[] = [];
  const metric = contract.metric;
  const dims = contract.dimensions || [];

  /* Metric resolution --------------------------------------------- */
  let metricExpr: string;
  let rootTable: string;

  if (metric.source === 'kpi') {
    const kpi = (layer.kpis || []).find(
      (candidate) => candidate.name.toLowerCase() === metric.technicalName.toLowerCase()
    );
    const formula = kpi?.sqlFormula || 'NULL';
    metricExpr = `(${formula})`;
    rootTable = deriveRootTableFromFormula(layer, formula);
  } else {
    const ref = resolveColumn(layer, metric.technicalName, metric.tableTechnicalName);
    if (!ref) throw new Error(`Metric column not found in semantic layer: ${metric.technicalName}`);
    rootTable = ref.tableTechnicalName;
    const columnRef = `${quoteQualified(rootTable)}.${quoteIdentifier(ref.columnTechnicalName)}`;
    if (metric.agg === 'count') metricExpr = `COUNT(${columnRef})`;
    else if (metric.agg === 'count_distinct') metricExpr = `COUNT(DISTINCT ${columnRef})`;
    else {
      const token = AGGREGATE_RULES[metric.agg]?.sqlToken;
      if (token !== 'SUM' && token !== 'AVG' && token !== 'MIN' && token !== 'MAX') {
        throw new Error(`Unsupported aggregate for column metric: ${metric.agg}`);
      }
      metricExpr = `${token}(${columnRef})`;
    }
  }
  const metricAliasName = metricAlias(metric);

  /* Dimensions ------------------------------------------------------ */
  const dimensionSelects: Array<{ expr: string; alias: string }> = [];
  const neededTables = new Set<string>([rootTable]);

  for (const dim of dims) {
    const ref = resolveColumn(layer, dim.technicalName, dim.tableTechnicalName);
    if (!ref) throw new Error(`Dimension column not found: ${dim.technicalName}`);
    neededTables.add(ref.tableTechnicalName);
    const columnRef = `${quoteQualified(ref.tableTechnicalName)}.${quoteIdentifier(ref.columnTechnicalName)}`;
    const alias = dimensionAlias(dim);
    const expr = dim.role === 'temporal' ? temporalExpr(columnRef, dim.temporalGrain || 'month') : columnRef;
    dimensionSelects.push({ expr, alias });
  }

  /* Joins ------------------------------------------------------------ */
  const joinClauses: string[] = [];
  for (const table of neededTables) {
    if (table === rootTable) continue;
    const path = resolveJoinPath(layer, rootTable, table);
    if (!path) throw new Error(`No declared join path between ${rootTable} and ${table}.`);
    let left = rootTable;
    for (const step of path) {
      joinClauses.push(
        `JOIN ${quoteQualified(step.table)} ON ${quoteQualified(step.table)}.${quoteIdentifier(step.rightColumn)} = ${quoteQualified(left)}.${quoteIdentifier(step.leftColumn)}`
      );
      left = step.table;
    }
  }

  /* WHERE ------------------------------------------------------------- */
  const whereClauses: string[] = [];
  for (const filter of contract.filters || []) {
    const rendered = renderFilter(filter, layer, parameters);
    if (rendered) whereClauses.push(rendered);
  }

  /* ORDER BY / LIMIT ---------------------------------------------------- */
  const hasTemporal = dims.some((d) => d.role === 'temporal');
  const orderByParts: string[] = hasTemporal
    ? dimensionSelects.map((entry) => `${entry.expr} ASC`)
    : [`${metricExpr} DESC`, ...dimensionSelects.map((entry) => entry.expr)];

  const requestedTop = dims.find((d) => d.limitTop)?.limitTop;
  const rawLimit = requestedTop || contract.rowLimit || DEFAULT_ROW_LIMIT;
  const limit = Math.min(Math.max(1, Math.trunc(Number(rawLimit))), MAX_ROW_LIMIT);

  const selectList = [
    ...dimensionSelects.map((entry) => `${entry.expr} AS ${quoteIdentifier(entry.alias)}`),
    `${metricExpr} AS ${quoteIdentifier(metricAliasName)}`
  ].join(',\n       ');

  const sqlParts = [`SELECT ${selectList}`, `FROM ${quoteQualified(rootTable)}`];
  for (const join of joinClauses) sqlParts.push(join);
  if (whereClauses.length) sqlParts.push(`WHERE ${whereClauses.join('\n  AND ')}`);
  if (dimensionSelects.length) {
    sqlParts.push(`GROUP BY ${dimensionSelects.map((entry) => entry.expr).join(', ')}`);
    sqlParts.push(`ORDER BY ${orderByParts.join(', ')}`);
  }
  sqlParts.push(`LIMIT ${limit};`);

  return { sql: sqlParts.join('\n'), parameters };
}

function deriveRootTableFromFormula(layer: SemanticLayerLike, formula: string): string {
  for (const table of layer.tables || []) {
    if (formula.includes(table.technicalName)) return table.technicalName;
  }
  return layer.tables?.[0]?.technicalName || 'unknown';
}
