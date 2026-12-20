/**
 * Dialecte ClickHouse (optionCSV_XLSX.md §6.1), rendu par select.ts.
 * Le connecteur ajoute join_use_nulls = 1 : sans lui, un LEFT JOIN sans correspondance rend 0 / '' au lieu de NULL.
 *
 * Écarts connus, non traduits : `/` rend toujours un Float64 (pas de division entière) ;
 * SUM sur zéro ligne rend 0 au lieu de NULL.
 */
import { DialectError } from '../connector';
import type { Dialect } from './select';

const unsupported = (what: string): never => {
  throw new DialectError(`Construction non traduisible vers ClickHouse : ${what}.`);
};

const ident = (name: string) => `\`${String(name).replace(/`/g, '``')}\``;
// Les barres obliques inverses sont refusées en amont par renderSql ; '' est accepté par ClickHouse.
const literal = (raw: string) => `'${String(raw)}'`;

const TRUNC: Record<string, string> = {
  day: 'toDate',
  week: 'toMonday',
  month: 'toStartOfMonth',
  quarter: 'toStartOfQuarter',
  year: 'toStartOfYear'
};
const PARTS: Record<string, string> = { YEAR: 'toYear', QUARTER: 'toQuarter', MONTH: 'toMonth', DAY: 'toDayOfMonth', WEEK: 'toISOWeek' };

export const CLICKHOUSE: Dialect = {
  name: 'ClickHouse',
  ident,
  literal,
  typedLiteral: (type, raw) => (type === 'DATE' ? `toDate(${literal(raw)})` : `toDateTime64(${literal(raw)}, 3)`),
  bool: (value) => (value ? 'true' : 'false'),
  castTypes: {
    NUMERIC: 'Decimal(38, 10)',
    DECIMAL: 'Decimal(38, 10)',
    INTEGER: 'Int64',
    INT: 'Int64',
    BIGINT: 'Int64',
    SMALLINT: 'Int16',
    FLOAT: 'Float64',
    REAL: 'Float64',
    DOUBLE: 'Float64',
    'DOUBLE PRECISION': 'Float64',
    TEXT: 'String',
    VARCHAR: 'String',
    CHAR: 'String',
    DATE: 'Date',
    TIMESTAMP: 'DateTime64(3)'
  },
  dateTrunc(unit, d) {
    const fn = TRUNC[unit.toLowerCase()];
    return fn ? `${fn}(${d})` : unsupported(`date_trunc('${unit}')`);
  },
  extract(field, d) {
    return PARTS[field] ? `${PARTS[field]}(${d})` : unsupported(`EXTRACT(${field})`);
  },
  round: (args) => `round(${args.join(', ')})`,
  aggregate: (name, inner, distinct) => `${name}(${distinct ? 'DISTINCT ' : ''}${inner})`,
  concat: (left, right) => `(${left} || ${right})`, // NULL si l'un est NULL, comme PostgreSQL
  groupByAlias: true,
  nativeNulls: true,
  limit({ distinct, columns, rest, orderBy }, limit, offset) {
    let sql = `SELECT ${distinct ? 'DISTINCT ' : ''}${columns} ${rest}${orderBy ? ` ${orderBy}` : ''}`;
    if (limit) sql += ` LIMIT ${limit}`;
    if (offset) sql += ` OFFSET ${offset}`;
    return sql;
  }
};
