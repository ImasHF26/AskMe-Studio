/**
 * Dialecte Snowflake (optionCSV_XLSX.md §6.1), rendu par select.ts : très proche de PostgreSQL,
 * mais la requête passe quand même par l'arbre (toute construction non prévue est refusée).
 * Hypothèse : paramètre de compte WEEK_START = 0 (défaut), la semaine commence le lundi.
 *
 * Écart connu, non traduit : `/` entre deux entiers ne tronque pas.
 */
import { DialectError } from '../connector';
import type { Dialect } from './select';

const unsupported = (what: string): never => {
  throw new DialectError(`Construction non traduisible vers Snowflake : ${what}.`);
};

const ident = (name: string) => `"${String(name).replace(/"/g, '""')}"`;
const literal = (raw: string) => `'${String(raw)}'`;
const UNITS = new Set(['day', 'week', 'month', 'quarter', 'year']);

export const SNOWFLAKE: Dialect = {
  name: 'Snowflake',
  ident,
  literal,
  typedLiteral: (type, raw) => `${type === 'DATE' ? 'DATE' : 'TIMESTAMP_NTZ'} ${literal(raw)}`,
  bool: (value) => (value ? 'TRUE' : 'FALSE'),
  castTypes: {
    NUMERIC: 'NUMBER(38, 10)',
    DECIMAL: 'NUMBER(38, 10)',
    INTEGER: 'NUMBER(38, 0)',
    INT: 'NUMBER(38, 0)',
    BIGINT: 'NUMBER(38, 0)',
    SMALLINT: 'NUMBER(38, 0)',
    FLOAT: 'FLOAT',
    REAL: 'FLOAT',
    DOUBLE: 'FLOAT',
    'DOUBLE PRECISION': 'FLOAT',
    TEXT: 'VARCHAR',
    VARCHAR: 'VARCHAR',
    CHAR: 'VARCHAR',
    DATE: 'DATE',
    TIMESTAMP: 'TIMESTAMP_NTZ'
  },
  dateTrunc(unit, d) {
    return UNITS.has(unit.toLowerCase()) ? `DATE_TRUNC('${unit.toUpperCase()}', ${d})` : unsupported(`date_trunc('${unit}')`);
  },
  extract(field, d) {
    if (field === 'WEEK') return `WEEKISO(${d})`;
    if (!['YEAR', 'QUARTER', 'MONTH', 'DAY'].includes(field)) unsupported(`EXTRACT(${field})`);
    return `EXTRACT(${field} FROM ${d})`;
  },
  round: (args) => `ROUND(${args.join(', ')})`,
  aggregate: (name, inner, distinct) => `${name}(${distinct ? 'DISTINCT ' : ''}${inner})`,
  concat: (left, right) => `(${left} || ${right})`,
  groupByAlias: true,
  nativeNulls: true,
  limit({ distinct, columns, rest, orderBy }, limit, offset) {
    let sql = `SELECT ${distinct ? 'DISTINCT ' : ''}${columns} ${rest}${orderBy ? ` ${orderBy}` : ''}`;
    if (limit) sql += ` LIMIT ${limit}`;
    if (offset) sql += ` OFFSET ${offset}`;
    return sql;
  }
};
