/**
 * Dialecte Oracle 12c+ (optionCSV_XLSX.md §6.1), rendu par select.ts.
 * Les dates en texte ('2024-03-01') sont comprises grâce au format de session fixé par le connecteur (NLS_DATE_FORMAT).
 *
 * Écarts connus, non traduits : la chaîne vide est NULL en Oracle ; `/` entre deux entiers ne tronque pas.
 */
import { DialectError } from '../connector';
import type { Dialect } from './select';

const unsupported = (what: string): never => {
  throw new DialectError(`Construction non traduisible vers Oracle : ${what}.`);
};

// Oracle refuse « " » dans un identifiant, même entre guillemets.
const ident = (name: string) => (String(name).includes('"') ? unsupported('guillemet dans un identifiant') : `"${name}"`);
const literal = (raw: string) => `'${String(raw)}'`;

const TRUNC: Record<string, string> = { day: 'DD', week: 'IW', month: 'MM', quarter: 'Q', year: 'YYYY' };

export const ORACLE: Dialect = {
  name: 'Oracle',
  ident,
  literal,
  typedLiteral: (type, raw) => `${type} ${literal(raw)}`,
  bool: () => unsupported('littéral booléen'),
  castTypes: {
    NUMERIC: 'NUMBER',
    DECIMAL: 'NUMBER',
    INTEGER: 'NUMBER(19)',
    INT: 'NUMBER(19)',
    BIGINT: 'NUMBER(19)',
    SMALLINT: 'NUMBER(5)',
    FLOAT: 'BINARY_DOUBLE',
    REAL: 'BINARY_DOUBLE',
    DOUBLE: 'BINARY_DOUBLE',
    'DOUBLE PRECISION': 'BINARY_DOUBLE',
    TEXT: 'VARCHAR2(4000)',
    VARCHAR: 'VARCHAR2(4000)',
    CHAR: 'VARCHAR2(4000)',
    DATE: 'DATE',
    TIMESTAMP: 'TIMESTAMP'
  },
  dateTrunc(unit, d) {
    const format = TRUNC[unit.toLowerCase()]; // IW : lundi de la semaine ISO
    return format ? `TRUNC(${d}, '${format}')` : unsupported(`date_trunc('${unit}')`);
  },
  extract(field, d) {
    if (field === 'QUARTER') return `TO_NUMBER(TO_CHAR(${d}, 'Q'))`;
    if (field === 'WEEK') return `TO_NUMBER(TO_CHAR(${d}, 'IW'))`;
    if (!['YEAR', 'MONTH', 'DAY'].includes(field)) unsupported(`EXTRACT(${field})`);
    return `EXTRACT(${field} FROM ${d})`;
  },
  round: (args) => `ROUND(${args.join(', ')})`,
  aggregate: (name, inner, distinct) => `${name}(${distinct ? 'DISTINCT ' : ''}${inner})`,
  // « || » d'Oracle ignore NULL ; PostgreSQL rend NULL.
  concat: (left, right) => `(CASE WHEN ${left} IS NULL OR ${right} IS NULL THEN NULL ELSE ${left} || ${right} END)`,
  modFunction: true,
  tableAliasWithoutAs: true,
  groupByAlias: false,
  nativeNulls: true,
  limit({ distinct, columns, rest, orderBy }, limit, offset) {
    let sql = `SELECT ${distinct ? 'DISTINCT ' : ''}${columns} ${rest}${orderBy ? ` ${orderBy}` : ''}`;
    if (offset) sql += ` OFFSET ${offset} ROWS`;
    if (limit) sql += offset ? ` FETCH NEXT ${limit} ROWS ONLY` : ` FETCH FIRST ${limit} ROWS ONLY`;
    return sql;
  }
};
