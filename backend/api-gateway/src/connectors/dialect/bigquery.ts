/**
 * Dialecte BigQuery (GoogleSQL) (optionCSV_XLSX.md §6.1), rendu par select.ts.
 * date_trunc passe par TIMESTAMP_TRUNC(CAST(d AS TIMESTAMP), …) : valable pour DATE, DATETIME et TIMESTAMP,
 * et rend un horodatage comme PostgreSQL.
 *
 * Écarts connus, non traduits : `/` rend toujours un FLOAT64 (ou NUMERIC) ; CONCAT exige des chaînes.
 */
import { DialectError } from '../connector';
import type { Dialect } from './select';

const unsupported = (what: string): never => {
  throw new DialectError(`Construction non traduisible vers BigQuery : ${what}.`);
};

const ident = (name: string) => (String(name).includes('`') ? unsupported('accent grave dans un identifiant') : `\`${name}\``);
// BigQuery n'accepte pas '' dans une chaîne : l'apostrophe s'échappe avec \' (les « \ » de l'utilisateur sont refusés en amont).
const literal = (raw: string) => `'${String(raw).replace(/''/g, "\\'")}'`;
const PARTS: Record<string, string> = { day: 'DAY', week: 'ISOWEEK', month: 'MONTH', quarter: 'QUARTER', year: 'YEAR' };

export const BIGQUERY: Dialect = {
  name: 'BigQuery',
  ident,
  literal,
  typedLiteral: (type, raw) => `${type} ${literal(raw)}`,
  bool: (value) => (value ? 'TRUE' : 'FALSE'),
  castTypes: {
    NUMERIC: 'NUMERIC',
    DECIMAL: 'NUMERIC',
    INTEGER: 'INT64',
    INT: 'INT64',
    BIGINT: 'INT64',
    SMALLINT: 'INT64',
    FLOAT: 'FLOAT64',
    REAL: 'FLOAT64',
    DOUBLE: 'FLOAT64',
    'DOUBLE PRECISION': 'FLOAT64',
    TEXT: 'STRING',
    VARCHAR: 'STRING',
    CHAR: 'STRING',
    DATE: 'DATE',
    TIMESTAMP: 'TIMESTAMP'
  },
  dateTrunc(unit, d) {
    const part = PARTS[unit.toLowerCase()];
    return part ? `TIMESTAMP_TRUNC(CAST(${d} AS TIMESTAMP), ${part})` : unsupported(`date_trunc('${unit}')`);
  },
  extract(field, d) {
    if (field === 'WEEK') return `EXTRACT(ISOWEEK FROM ${d})`;
    if (!['YEAR', 'QUARTER', 'MONTH', 'DAY'].includes(field)) unsupported(`EXTRACT(${field})`);
    return `EXTRACT(${field} FROM ${d})`;
  },
  round: (args) => `ROUND(${args.join(', ')})`,
  aggregate: (name, inner, distinct) => `${name}(${distinct ? 'DISTINCT ' : ''}${inner})`,
  modFunction: true,
  groupByAlias: true,
  nativeNulls: true,
  limit({ distinct, columns, rest, orderBy }, limit, offset) {
    let sql = `SELECT ${distinct ? 'DISTINCT ' : ''}${columns} ${rest}${orderBy ? ` ${orderBy}` : ''}`;
    if (limit) sql += ` LIMIT ${limit}`;
    if (offset) sql += ` OFFSET ${offset}`;
    return sql;
  }
};
