/**
 * Rendu MySQL / MariaDB d'un SELECT AskMe-SQL (arbre node-sql-parser, lu en dialecte PostgreSQL).
 * Règles : optionCSV_XLSX.md §6.1. Chaque construction non prévue lève une DialectError.
 *
 * Écarts connus, non traduits (le rapport les cite) : `=` et `LIKE` sont insensibles à la casse avec
 * les collations MySQL par défaut, et `/` entre deux entiers ne tronque pas comme en PostgreSQL.
 */
import { DialectError } from '../connector';

type Node = Record<string, any>;

const ident = (name: string) => `\`${String(name).replace(/`/g, '``')}\``;
// node-sql-parser garde le texte brut du littéral (apostrophes déjà doublées, syntaxe commune aux deux moteurs) ;
// les barres obliques inverses sont refusées en amont par renderSql.
const literal = (value: string) => `'${String(value)}'`;

const COMPARISONS = new Set(['=', '<>', '!=', '<', '>', '<=', '>=', '+', '-', '*', '/', '%', 'AND', 'OR', 'LIKE', 'NOT LIKE']);
const AGGREGATES = new Set(['SUM', 'AVG', 'COUNT', 'MIN', 'MAX']);
const EXTRACT_FIELDS = new Set(['YEAR', 'QUARTER', 'MONTH', 'DAY']);

const CAST_TYPES: Record<string, string> = {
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
};

function unsupported(what: string): never {
  throw new DialectError(`Construction non traduisible vers MySQL : ${what}.`);
}

function columnName(column: unknown): string {
  if (typeof column === 'string') return column;
  const value = (column as Node)?.expr?.value;
  if (typeof value !== 'string') unsupported('nom de colonne');
  return value;
}

/** date_trunc(granularité, d) de PostgreSQL : premier jour de la période. */
function dateTrunc(unit: string, d: string): string {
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
}

function functionCall(node: Node): string {
  const name = String(node.name?.name?.[0]?.value ?? '').toLowerCase();
  const args: Node[] = node.args?.value ?? [];
  if (node.over) unsupported('fonction de fenêtrage');
  if (name === 'date_trunc') {
    const [unit, source] = args;
    if (args.length !== 2 || unit?.type !== 'single_quote_string') unsupported('date_trunc sans granularité littérale');
    return dateTrunc(unit.value, expr(source));
  }
  if (name === 'not' && args.length === 1) return `(NOT ${expr(args[0])})`; // « NOT (…) » lu comme une fonction
  if (name === 'nullif' || name === 'coalesce' || name === 'round') {
    return `${name.toUpperCase()}(${args.map(expr).join(', ')})`;
  }
  return unsupported(`fonction ${name}`);
}

function binary(node: Node): string {
  const op = String(node.operator).toUpperCase();
  const left = expr(node.left);
  switch (op) {
    case 'ILIKE':
      return `(LOWER(${left}) LIKE LOWER(${expr(node.right)}))`;
    case 'NOT ILIKE':
      return `(LOWER(${left}) NOT LIKE LOWER(${expr(node.right)}))`;
    case '||':
      return `CONCAT(${left}, ${expr(node.right)})`;
    case 'IN':
    case 'NOT IN':
      return `(${left} ${op} ${expr(node.right)})`;
    case 'BETWEEN':
    case 'NOT BETWEEN': {
      const [low, high] = node.right?.value ?? [];
      if (!low || !high) unsupported('BETWEEN incomplet');
      return `(${left} ${op} ${expr(low)} AND ${expr(high)})`;
    }
    case 'IS':
    case 'IS NOT':
      return `(${left} ${op} ${expr(node.right)})`;
    default:
      if (!COMPARISONS.has(op)) unsupported(`opérateur ${op}`);
      return `(${left} ${op} ${expr(node.right)})`;
  }
}

function expr(node: Node): string {
  if (!node || typeof node !== 'object') return unsupported('expression vide');
  switch (node.type) {
    case 'column_ref': {
      const column = columnName(node.column);
      const parts = [node.db, node.schema, node.table].filter((part) => typeof part === 'string' && part);
      return [...parts.map(ident), column === '*' ? '*' : ident(column)].join('.');
    }
    case 'star':
      return '*';
    case 'number':
      return String(node.value);
    case 'single_quote_string':
    case 'string':
      return literal(node.value);
    case 'bool':
      return node.value ? 'TRUE' : 'FALSE';
    case 'null':
      return 'NULL';
    case 'date':
    case 'timestamp':
      return `${String(node.type).toUpperCase()} ${literal(node.value)}`;
    case 'expr_list':
      return `(${(node.value as Node[]).map(expr).join(', ')})`;
    case 'binary_expr':
      return binary(node);
    case 'unary_expr': {
      const op = String(node.operator).toUpperCase();
      if (op !== 'NOT' && op !== '-') unsupported(`opérateur ${op}`);
      return `(${op === 'NOT' ? 'NOT ' : '-'}${expr(node.expr)})`;
    }
    case 'aggr_func': {
      const name = String(node.name).toUpperCase();
      if (!AGGREGATES.has(name)) unsupported(`agrégat ${name}`);
      if (node.over) unsupported('fonction de fenêtrage');
      const arg = node.args?.expr;
      const inner = arg?.type === 'star' ? '*' : expr(arg);
      return `${name}(${node.args?.distinct ? 'DISTINCT ' : ''}${inner})`;
    }
    case 'function':
      return functionCall(node);
    case 'extract': {
      const field = String(node.args?.field ?? '').toUpperCase();
      const source = expr(node.args?.source);
      if (field === 'WEEK') return `WEEK(${source}, 3)`; // semaine ISO, comme PostgreSQL
      if (!EXTRACT_FIELDS.has(field)) unsupported(`EXTRACT(${field})`);
      return `EXTRACT(${field} FROM ${source})`;
    }
    case 'cast': {
      const target = String(node.target?.[0]?.dataType ?? '').toUpperCase();
      const mapped = CAST_TYPES[target];
      if (!mapped) unsupported(`CAST vers ${target || 'type inconnu'}`);
      return `CAST(${expr(node.expr)} AS ${mapped})`;
    }
    case 'case': {
      const parts = (node.args as Node[]).map((arg) =>
        arg.type === 'when' ? `WHEN ${expr(arg.cond)} THEN ${expr(arg.result)}` : `ELSE ${expr(arg.result)}`
      );
      return `(CASE${node.expr ? ` ${expr(node.expr)}` : ''} ${parts.join(' ')} END)`;
    }
    default:
      return unsupported(`nœud ${node.type}`);
  }
}

function tableRef(item: Node): string {
  if (item.expr || !item.table) unsupported('sous-requête ou source sans table');
  const name = [item.db, item.table].filter(Boolean).map(ident).join('.');
  return item.as ? `${name} AS ${ident(item.as)}` : name;
}

const JOINS = new Set(['JOIN', 'INNER JOIN', 'LEFT JOIN', 'LEFT OUTER JOIN', 'RIGHT JOIN', 'RIGHT OUTER JOIN', 'CROSS JOIN']);

function fromClause(items: Node[]): string {
  return items
    .map((item, index) => {
      if (index === 0) return tableRef(item);
      if (!item.join) return `, ${tableRef(item)}`;
      const join = String(item.join).toUpperCase();
      if (!JOINS.has(join)) unsupported(join);
      if (item.using) unsupported('JOIN … USING');
      return ` ${join} ${tableRef(item)}${item.on ? ` ON ${expr(item.on)}` : ''}`;
    })
    .join('');
}

type Selected = { alias?: string; rendered: string; aggregate: boolean };

const hasAggregate = (node: unknown): boolean =>
  Boolean(node) && typeof node === 'object' && ((node as Node).type === 'aggr_func' || Object.values(node as Node).some(hasAggregate));

/**
 * PostgreSQL range les NULL en dernier en ASC et en premier en DESC ; MySQL fait l'inverse : on l'impose avec « (x IS NULL) ».
 * Quand l'ORDER BY cite un alias ou une position, x est l'expression si c'est un agrégat (MariaDB refuse l'alias
 * d'un agrégat dans une expression), l'alias sinon (MySQL only_full_group_by refuse l'expression d'un GROUP BY par alias).
 */
function orderItem(item: Node, selected: Selected[]): string {
  const direction = String(item.type || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
  const rendered = expr(item.expr);
  const column =
    item.expr?.type === 'number'
      ? selected[Number(item.expr.value) - 1]
      : item.expr?.type === 'column_ref' && !item.expr.table
        ? selected.find((candidate) => candidate.alias === columnName(item.expr.column))
        : undefined;
  const target = column?.aggregate ? column.rendered : column?.alias ? ident(column.alias) : undefined;
  if (item.expr?.type === 'number' && !target) return `${rendered} ${direction}`; // position sans alias ni agrégat
  const nulls = String(item.nulls || '').toUpperCase();
  const nullsLast = nulls ? nulls === 'NULLS LAST' : direction === 'ASC';
  return `(${target ?? rendered} IS NULL) ${nullsLast ? 'ASC' : 'DESC'}, ${rendered} ${direction}`;
}

export function renderMysqlSelect(ast: Node): string {
  if (ast.type !== 'select') unsupported(`instruction ${ast.type}`);
  if (ast.with) unsupported('WITH');
  if (ast._next || ast.set_op) unsupported('UNION');
  if (ast.window) unsupported('WINDOW');
  if (ast.into?.position) unsupported('SELECT INTO');
  if (!Array.isArray(ast.from) || !ast.from.length) unsupported('SELECT sans FROM');
  if (ast.distinct?.type && String(ast.distinct.type).toUpperCase() !== 'DISTINCT') unsupported('DISTINCT ON');

  const selected: Selected[] = (ast.columns as Node[]).map((column) => {
    // « "col"::type » : le parseur place la conversion sur l'élément de colonne lui-même.
    const node = column.type === 'cast' ? column : column.expr;
    return {
      alias: column.as ? String(column.as) : undefined,
      rendered: node?.type === 'star' ? '*' : expr(node),
      aggregate: hasAggregate(node)
    };
  });
  const columns = selected.map(({ alias, rendered }) => (alias ? `${rendered} AS ${ident(alias)}` : rendered)).join(', ');

  let sql = `SELECT ${ast.distinct?.type ? 'DISTINCT ' : ''}${columns} FROM ${fromClause(ast.from)}`;
  if (ast.where) sql += ` WHERE ${expr(ast.where)}`;
  const groupBy: Node[] = ast.groupby?.columns ?? (Array.isArray(ast.groupby) ? ast.groupby : []);
  if (groupBy.length) sql += ` GROUP BY ${groupBy.map(expr).join(', ')}`;
  if (ast.having) sql += ` HAVING ${expr(ast.having)}`;
  if (ast.orderby?.length) sql += ` ORDER BY ${(ast.orderby as Node[]).map((item) => orderItem(item, selected)).join(', ')}`;

  const limit: Node[] = ast.limit?.value ?? [];
  if (limit.length) {
    const separator = String(ast.limit.seperator || '').toLowerCase();
    sql += separator === 'offset' ? ` LIMIT ${expr(limit[0])} OFFSET ${expr(limit[1])}` : ` LIMIT ${limit.map(expr).join(', ')}`;
  }
  return sql;
}
