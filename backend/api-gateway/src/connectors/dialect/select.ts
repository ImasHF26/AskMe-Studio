/**
 * Rendu d'un SELECT AskMe-SQL (arbre node-sql-parser, lu en dialecte PostgreSQL) vers un moteur cible.
 * Le parcours est commun ; chaque moteur décrit ses différences dans un `Dialect` (mysql.ts, tsql.ts).
 * Règles : optionCSV_XLSX.md §6.1. Chaque construction non prévue lève une DialectError.
 */
import { DialectError } from '../connector';

export type Node = Record<string, any>;

export interface Dialect {
  /** Nom affiché dans les erreurs. */
  name: string;
  ident(name: string): string;
  /** Littéral texte ; `raw` garde les apostrophes doublées (syntaxe commune). */
  literal(raw: string): string;
  /** Littéral typé `DATE '…'` / `TIMESTAMP '…'`. */
  typedLiteral(type: 'DATE' | 'TIMESTAMP', raw: string): string;
  bool(value: boolean): string;
  castTypes: Record<string, string>;
  dateTrunc(unit: string, d: string): string;
  /** EXTRACT(field FROM d), field en majuscules. */
  extract(field: string, d: string): string;
  round(args: string[]): string;
  aggregate(name: string, inner: string, distinct: boolean): string;
  /** `a || b` de PostgreSQL : NULL si l'un des deux est NULL. Défaut : CONCAT(a, b). */
  concat?(left: string, right: string): string;
  /** `%` s'écrit MOD(a, b) (Oracle, BigQuery). */
  modFunction?: boolean;
  /** Alias de table sans « AS » (Oracle). */
  tableAliasWithoutAs?: boolean;
  /** false : GROUP BY par alias ou position remplacé par l'expression (SQL Server, Oracle). */
  groupByAlias: boolean;
  /** Le moteur accepte « NULLS FIRST / LAST » : on l'écrit toujours, sans clé de tri ajoutée. */
  nativeNulls?: boolean;
  /** Sinon, clé de tri qui range les NULL comme PostgreSQL ; `nullsLast` : NULL après les valeurs. */
  nullsKey?(target: string, nullsLast: boolean): string;
  /** Ce que teste nullsKey quand l'ORDER BY cite un alias ou une position. */
  orderTarget?(column: Selected): string | undefined;
  /** false : pas d'émulation des NULL avec DISTINCT (SQL Server exige les clés de tri dans la liste). */
  nullsKeyWithDistinct?: boolean;
  /** Assemble la limite (AskMe-SQL en impose toujours une). */
  limit(parts: SelectParts, limit?: string, offset?: string): string;
}

export interface SelectParts {
  distinct: boolean;
  columns: string;
  rest: string; // FROM … HAVING …
  orderBy: string; // « ORDER BY … » ou vide
}

export type Selected = { alias?: string; rendered: string; aggregate: boolean };

const COMPARISONS = new Set(['=', '<>', '!=', '<', '>', '<=', '>=', '+', '-', '*', '/', '%', 'AND', 'OR', 'LIKE', 'NOT LIKE']);
const AGGREGATES = new Set(['SUM', 'AVG', 'COUNT', 'MIN', 'MAX']);
const JOINS = new Set(['JOIN', 'INNER JOIN', 'LEFT JOIN', 'LEFT OUTER JOIN', 'RIGHT JOIN', 'RIGHT OUTER JOIN', 'CROSS JOIN']);

const hasAggregate = (node: unknown): boolean =>
  Boolean(node) && typeof node === 'object' && ((node as Node).type === 'aggr_func' || Object.values(node as Node).some(hasAggregate));

export function renderSelect(ast: Node, d: Dialect): string {
  const unsupported = (what: string): never => {
    throw new DialectError(`Construction non traduisible vers ${d.name} : ${what}.`);
  };

  const columnName = (column: unknown): string => {
    if (typeof column === 'string') return column;
    const value = (column as Node)?.expr?.value;
    if (typeof value !== 'string') unsupported('nom de colonne');
    return value;
  };

  const functionCall = (node: Node): string => {
    const name = String(node.name?.name?.[0]?.value ?? '').toLowerCase();
    const args: Node[] = node.args?.value ?? [];
    if (node.over) unsupported('fonction de fenêtrage');
    if (name === 'date_trunc') {
      const [unit, source] = args;
      if (args.length !== 2 || unit?.type !== 'single_quote_string') unsupported('date_trunc sans granularité littérale');
      return d.dateTrunc(unit.value, expr(source));
    }
    if (name === 'not' && args.length === 1) return `(NOT ${expr(args[0])})`; // « NOT (…) » lu comme une fonction
    if (name === 'round') return d.round(args.map(expr));
    if (name === 'nullif' || name === 'coalesce') return `${name.toUpperCase()}(${args.map(expr).join(', ')})`;
    return unsupported(`fonction ${name}`);
  };

  const binary = (node: Node): string => {
    const op = String(node.operator).toUpperCase();
    const left = expr(node.left);
    switch (op) {
      case 'ILIKE':
        return `(LOWER(${left}) LIKE LOWER(${expr(node.right)}))`;
      case 'NOT ILIKE':
        return `(LOWER(${left}) NOT LIKE LOWER(${expr(node.right)}))`;
      case '||':
        return d.concat ? d.concat(left, expr(node.right)) : `CONCAT(${left}, ${expr(node.right)})`;
      case 'BETWEEN':
      case 'NOT BETWEEN': {
        const [low, high] = node.right?.value ?? [];
        if (!low || !high) unsupported('BETWEEN incomplet');
        return `(${left} ${op} ${expr(low)} AND ${expr(high)})`;
      }
      case 'IN':
      case 'NOT IN':
      case 'IS':
      case 'IS NOT':
        return `(${left} ${op} ${expr(node.right)})`;
      default:
        if (!COMPARISONS.has(op)) unsupported(`opérateur ${op}`);
        if (op === '%' && d.modFunction) return `MOD(${left}, ${expr(node.right)})`;
        return `(${left} ${op} ${expr(node.right)})`;
    }
  };

  function expr(node: Node): string {
    if (!node || typeof node !== 'object') return unsupported('expression vide');
    switch (node.type) {
      case 'column_ref': {
        const column = columnName(node.column);
        const parts = [node.db, node.schema, node.table].filter((part) => typeof part === 'string' && part);
        return [...parts.map(d.ident), column === '*' ? '*' : d.ident(column)].join('.');
      }
      case 'star':
        return '*';
      case 'number':
        return String(node.value);
      case 'single_quote_string':
      case 'string':
        return d.literal(node.value);
      case 'bool':
        return d.bool(Boolean(node.value));
      case 'null':
        return 'NULL';
      case 'date':
      case 'timestamp':
        return d.typedLiteral(String(node.type).toUpperCase() as 'DATE' | 'TIMESTAMP', node.value);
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
        return d.aggregate(name, arg?.type === 'star' ? '*' : expr(arg), Boolean(node.args?.distinct));
      }
      case 'function':
        return functionCall(node);
      case 'extract':
        return d.extract(String(node.args?.field ?? '').toUpperCase(), expr(node.args?.source));
      case 'cast': {
        const target = String(node.target?.[0]?.dataType ?? '').toUpperCase();
        const mapped = d.castTypes[target];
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

  const tableRef = (item: Node): string => {
    if (item.expr || !item.table) unsupported('sous-requête ou source sans table');
    const name = [item.db, item.table].filter(Boolean).map(d.ident).join('.');
    return item.as ? `${name}${d.tableAliasWithoutAs ? '' : ' AS'} ${d.ident(item.as)}` : name;
  };

  const fromClause = (items: Node[]): string =>
    items
      .map((item, index) => {
        if (index === 0) return tableRef(item);
        if (!item.join) return `, ${tableRef(item)}`;
        const join = String(item.join).toUpperCase();
        if (!JOINS.has(join)) unsupported(join);
        if (item.using) unsupported('JOIN … USING');
        return ` ${join} ${tableRef(item)}${item.on ? ` ON ${expr(item.on)}` : ''}`;
      })
      .join('');

  if (ast.type !== 'select') unsupported(`instruction ${ast.type}`);
  if (ast.with) unsupported('WITH');
  if (ast._next || ast.set_op) unsupported('UNION');
  if (ast.window) unsupported('WINDOW');
  if (ast.into?.position) unsupported('SELECT INTO');
  if (!Array.isArray(ast.from) || !ast.from.length) unsupported('SELECT sans FROM');
  if (ast.distinct?.type && String(ast.distinct.type).toUpperCase() !== 'DISTINCT') unsupported('DISTINCT ON');
  const distinct = Boolean(ast.distinct?.type);

  const selected: Selected[] = (ast.columns as Node[]).map((column) => {
    // « "col"::type » : le parseur place la conversion sur l'élément de colonne lui-même.
    const node = column.type === 'cast' ? column : column.expr;
    return {
      alias: column.as ? String(column.as) : undefined,
      rendered: node?.type === 'star' ? '*' : expr(node),
      aggregate: hasAggregate(node)
    };
  });
  const columns = selected.map(({ alias, rendered }) => (alias ? `${rendered} AS ${d.ident(alias)}` : rendered)).join(', ');

  /** Colonne du SELECT citée par position ou par alias (sans préfixe de table). */
  const selectedFor = (node: Node): Selected | undefined =>
    node?.type === 'number'
      ? selected[Number(node.value) - 1]
      : node?.type === 'column_ref' && !node.table
        ? selected.find((candidate) => candidate.alias === columnName(node.column))
        : undefined;

  const groupItem = (node: Node): string => {
    if (d.groupByAlias) return expr(node);
    const column = selectedFor(node);
    if (!column) return expr(node);
    if (column.rendered === '*' || column.aggregate) unsupported('GROUP BY sur * ou sur un agrégat');
    return column.rendered;
  };

  const orderItem = (item: Node): string => {
    const direction = String(item.type || 'ASC').toUpperCase() === 'DESC' ? 'DESC' : 'ASC';
    const rendered = expr(item.expr);
    const nulls = String(item.nulls || '').toUpperCase();
    // PostgreSQL : NULL en dernier en ASC, en premier en DESC, sauf NULLS FIRST / LAST explicite.
    const nullsLast = nulls ? nulls === 'NULLS LAST' : direction === 'ASC';
    if (d.nativeNulls) return `${rendered} ${direction} NULLS ${nullsLast ? 'LAST' : 'FIRST'}`;
    if (!d.nullsKey || !d.orderTarget) return unsupported('tri des NULL');
    const column = selectedFor(item.expr);
    const target = column && column.rendered !== '*' ? d.orderTarget(column) : undefined;
    const isPosition = item.expr?.type === 'number';
    if ((isPosition && !target) || (distinct && !d.nullsKeyWithDistinct)) return `${rendered} ${direction}`;
    return `${d.nullsKey(target ?? rendered, nullsLast)}, ${rendered} ${direction}`;
  };

  let rest = `FROM ${fromClause(ast.from)}`;
  if (ast.where) rest += ` WHERE ${expr(ast.where)}`;
  const groupBy: Node[] = ast.groupby?.columns ?? (Array.isArray(ast.groupby) ? ast.groupby : []);
  if (groupBy.length) rest += ` GROUP BY ${groupBy.map(groupItem).join(', ')}`;
  if (ast.having) rest += ` HAVING ${expr(ast.having)}`;
  const orderBy = ast.orderby?.length ? `ORDER BY ${(ast.orderby as Node[]).map(orderItem).join(', ')}` : '';

  const limit: Node[] = ast.limit?.value ?? [];
  const parts = { distinct, columns, rest, orderBy };
  if (!limit.length) return d.limit(parts);
  const separator = String(ast.limit.seperator || '').toLowerCase();
  if (separator === 'offset') return d.limit(parts, expr(limit[0]), expr(limit[1]));
  if (limit.length === 2) return d.limit(parts, expr(limit[1]), expr(limit[0])); // LIMIT m, n
  return d.limit(parts, expr(limit[0]));
}
