/**
 * Dialecte SQL Server (T-SQL, 2016+) (optionCSV_XLSX.md §6.1), rendu par select.ts.
 * date_trunc s'écrit avec DATEFROMPARTS, valable sur toutes les versions : pas de choix selon la version (DATETRUNC = 2022+).
 *
 * Écarts connus, non traduits : comparaisons insensibles à la casse avec les collations `_CI` par défaut ;
 * SUM sur une colonne `int` reste un `int` (dépassement au-delà de 2^31) ; AVG est calculé en FLOAT.
 */
import { DialectError } from '../connector';
import type { Dialect } from './select';

const ident = (name: string) => `[${String(name).replace(/]/g, ']]')}]`;
// N'…' : littéral Unicode, sinon « Fès » passe par la page de code de la base.
const literal = (raw: string) => `N'${String(raw)}'`;

const unsupported = (what: string): never => {
  throw new DialectError(`Construction non traduisible vers SQL Server : ${what}.`);
};

const DATEPART: Record<string, string> = { YEAR: 'year', QUARTER: 'quarter', MONTH: 'month', DAY: 'day', WEEK: 'iso_week' };

export const TSQL: Dialect = {
  name: 'SQL Server',
  ident,
  literal,
  typedLiteral: (type, raw) => `CAST(${literal(raw)} AS ${type === 'DATE' ? 'DATE' : 'DATETIME2'})`,
  bool: () => unsupported('littéral booléen'),
  castTypes: {
    NUMERIC: 'DECIMAL(38, 10)',
    DECIMAL: 'DECIMAL(38, 10)',
    INTEGER: 'INT',
    INT: 'INT',
    BIGINT: 'BIGINT',
    SMALLINT: 'SMALLINT',
    FLOAT: 'FLOAT',
    REAL: 'REAL',
    DOUBLE: 'FLOAT',
    'DOUBLE PRECISION': 'FLOAT',
    TEXT: 'NVARCHAR(4000)',
    VARCHAR: 'NVARCHAR(4000)',
    CHAR: 'NVARCHAR(4000)',
    DATE: 'DATE',
    TIMESTAMP: 'DATETIME2'
  },
  dateTrunc(unit, d) {
    switch (unit.toLowerCase()) {
      case 'day':
        return `CAST(${d} AS DATE)`;
      case 'week': // lundi de la semaine ISO, quel que soit SET DATEFIRST
        return `DATEADD(day, -((DATEPART(weekday, ${d}) + @@DATEFIRST - 2) % 7), CAST(${d} AS DATE))`;
      case 'month':
        return `DATEFROMPARTS(YEAR(${d}), MONTH(${d}), 1)`;
      case 'quarter':
        return `DATEFROMPARTS(YEAR(${d}), (DATEPART(quarter, ${d}) - 1) * 3 + 1, 1)`;
      case 'year':
        return `DATEFROMPARTS(YEAR(${d}), 1, 1)`;
      default:
        return unsupported(`date_trunc('${unit}')`);
    }
  },
  extract(field, d) {
    if (!DATEPART[field]) unsupported(`EXTRACT(${field})`);
    return `DATEPART(${DATEPART[field]}, ${d})`;
  },
  round: (args) => `ROUND(${args.join(', ')}${args.length === 1 ? ', 0' : ''})`,
  // AVG d'un entier est un entier en T-SQL, et celui d'un décimal est tronqué à 6 décimales : en FLOAT,
  // la moyenne garde ~15 chiffres significatifs, comme le numeric de PostgreSQL à l'affichage.
  aggregate: (name, inner, distinct) => `${name}(${distinct ? 'DISTINCT ' : ''}${name === 'AVG' ? `CAST(${inner} AS FLOAT)` : inner})`,
  // CONCAT de T-SQL traite NULL comme '' ; PostgreSQL rend NULL.
  concat: (left, right) => `(CASE WHEN ${left} IS NULL OR ${right} IS NULL THEN NULL ELSE CONCAT(${left}, ${right}) END)`,
  groupByAlias: false,
  // SQL Server range les NULL en premier en ASC, comme MySQL.
  nullsKey: (target, nullsLast) => `CASE WHEN ${target} IS NULL THEN 1 ELSE 0 END ${nullsLast ? 'ASC' : 'DESC'}`,
  // Un alias n'est pas accepté dans une expression d'ORDER BY : on teste l'expression elle-même.
  orderTarget: (column) => column.rendered,
  nullsKeyWithDistinct: false,
  limit({ distinct, columns, rest, orderBy }, limit, offset) {
    const head = `SELECT ${distinct ? 'DISTINCT ' : ''}`;
    if (limit && offset) {
      // OFFSET … FETCH exige un ORDER BY.
      return `${head}${columns} ${rest} ${orderBy || 'ORDER BY (SELECT NULL)'} OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`;
    }
    return `${head}${limit ? `TOP (${limit}) ` : ''}${columns} ${rest}${orderBy ? ` ${orderBy}` : ''}`;
  }
};
