/**
 * Dialecte MySQL / MariaDB (optionCSV_XLSX.md §6.1), rendu par select.ts.
 *
 * Écarts connus, non traduits (le rapport les cite) : `=` et `LIKE` sont insensibles à la casse avec
 * les collations MySQL par défaut, et `/` entre deux entiers ne tronque pas comme en PostgreSQL.
 */
import { DialectError } from '../connector';
import type { Dialect } from './select';

const ident = (name: string) => `\`${String(name).replace(/`/g, '``')}\``;
// Les barres obliques inverses sont refusées en amont par renderSql.
const literal = (raw: string) => `'${String(raw)}'`;

const unsupported = (what: string): never => {
  throw new DialectError(`Construction non traduisible vers MySQL : ${what}.`);
};

export const MYSQL: Dialect = {
  name: 'MySQL',
  ident,
  literal,
  typedLiteral: (type, raw) => `${type} ${literal(raw)}`,
  bool: (value) => (value ? 'TRUE' : 'FALSE'),
  castTypes: {
    NUMERIC: 'DECIMAL(38, 10)',
    DECIMAL: 'DECIMAL(38, 10)',
    INTEGER: 'SIGNED',
    INT: 'SIGNED',
    BIGINT: 'SIGNED',
    SMALLINT: 'SIGNED',
    FLOAT: 'DOUBLE',
    REAL: 'DOUBLE',
    DOUBLE: 'DOUBLE',
    'DOUBLE PRECISION': 'DOUBLE',
    TEXT: 'CHAR',
    VARCHAR: 'CHAR',
    CHAR: 'CHAR',
    DATE: 'DATE',
    TIMESTAMP: 'DATETIME'
  },
  /** date_trunc(granularité, d) de PostgreSQL : premier jour de la période. */
  dateTrunc(unit, d) {
    switch (unit.toLowerCase()) {
      case 'day':
        return `DATE(${d})`;
      case 'week': // semaine ISO, commençant le lundi comme en PostgreSQL
        return `DATE_SUB(DATE(${d}), INTERVAL WEEKDAY(${d}) DAY)`;
      case 'month':
        return `CAST(DATE_FORMAT(${d}, '%Y-%m-01') AS DATE)`;
      case 'quarter':
        return `(MAKEDATE(YEAR(${d}), 1) + INTERVAL (QUARTER(${d}) - 1) QUARTER)`;
      case 'year':
        return `MAKEDATE(YEAR(${d}), 1)`;
      default:
        return unsupported(`date_trunc('${unit}')`);
    }
  },
  extract(field, d) {
    if (field === 'WEEK') return `WEEK(${d}, 3)`; // semaine ISO, comme PostgreSQL
    if (!['YEAR', 'QUARTER', 'MONTH', 'DAY'].includes(field)) unsupported(`EXTRACT(${field})`);
    return `EXTRACT(${field} FROM ${d})`;
  },
  round: (args) => `ROUND(${args.join(', ')})`,
  aggregate: (name, inner, distinct) => `${name}(${distinct ? 'DISTINCT ' : ''}${inner})`,
  groupByAlias: true,
  // PostgreSQL range les NULL en dernier en ASC et en premier en DESC ; MySQL fait l'inverse.
  nullsKey: (target, nullsLast) => `(${target} IS NULL) ${nullsLast ? 'ASC' : 'DESC'}`,
  // Expression pour un agrégat (MariaDB refuse l'alias d'un agrégat dans une expression), alias sinon
  // (MySQL only_full_group_by refuse l'expression d'un GROUP BY par alias).
  orderTarget: (column) => (column.aggregate ? column.rendered : column.alias ? ident(column.alias) : undefined),
  nullsKeyWithDistinct: true,
  limit({ distinct, columns, rest, orderBy }, limit, offset) {
    let sql = `SELECT ${distinct ? 'DISTINCT ' : ''}${columns} ${rest}${orderBy ? ` ${orderBy}` : ''}`;
    if (limit) sql += ` LIMIT ${limit}`;
    if (offset) sql += ` OFFSET ${offset}`;
    return sql;
  }
};
