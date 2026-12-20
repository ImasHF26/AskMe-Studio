/**
 * Traducteur AskMe-SQL → SQL natif du moteur cible (optionCSV_XLSX.md §6).
 * AskMe-SQL est le sous-ensemble PostgreSQL déjà validé par la garde SQL. PostgreSQL : identité.
 * Autres moteurs : l'arbre est lu par node-sql-parser, puis réécrit par notre code ; tout nœud
 * inconnu provoque une erreur (jamais de recopie telle quelle : `sqlify` ne traduit pas le sens).
 */
import { Parser } from 'node-sql-parser';
import { DialectError, type EngineId } from '../connector';
import { BIGQUERY } from './bigquery';
import { CLICKHOUSE } from './clickhouse';
import { MYSQL } from './mysql';
import { ORACLE } from './oracle';
import { renderSelect, type Dialect } from './select';
import { SNOWFLAKE } from './snowflake';
import { TSQL } from './tsql';

const parser = new Parser();

const DIALECTS: Partial<Record<EngineId, Dialect>> = {
  mysql: MYSQL,
  mariadb: MYSQL,
  sqlserver: TSQL,
  oracle: ORACLE,
  snowflake: SNOWFLAKE,
  bigquery: BIGQUERY,
  clickhouse: CLICKHOUSE
};

export function renderSql(askmeSql: string, engine: EngineId): string {
  if (engine === 'postgresql') return askmeSql;
  const dialect = DIALECTS[engine];
  if (!dialect) throw new DialectError(`Le moteur « ${engine} » n'a pas encore de traducteur de dialecte.`);

  // Le parseur interprète « \ » comme un échappement (PostgreSQL non) : la valeur changerait sans erreur.
  if (askmeSql.includes('\\')) {
    throw new DialectError(`Barre oblique inverse non prise en charge dans une requête traduite vers ${dialect.name}.`);
  }

  let ast: unknown;
  try {
    ast = parser.astify(askmeSql, { database: 'postgresql' });
  } catch (error) {
    throw new DialectError(`Requête illisible pour la traduction : ${error instanceof Error ? error.message : String(error)}`);
  }
  const statements = Array.isArray(ast) ? ast : [ast];
  if (statements.length !== 1) throw new DialectError('Une seule requête est autorisée.');
  // node-sql-parser perd « "colonne"::type » sans erreur : on vérifie que chaque « :: » est bien dans l'arbre.
  const castsInText = (askmeSql.replace(/'(?:[^']|'')*'/g, "''").match(/::/g) || []).length;
  if (castsInText !== countCasts(statements[0])) {
    throw new DialectError('Conversion « :: » non reconnue par le traducteur : écrivez CAST(… AS type).');
  }
  return renderSelect(statements[0] as Record<string, any>, dialect);
}

function countCasts(node: unknown): number {
  if (!node || typeof node !== 'object') return 0;
  const self = (node as Record<string, unknown>).symbol === '::' ? 1 : 0;
  return self + Object.values(node as Record<string, unknown>).reduce<number>((sum, child) => sum + countCasts(child), 0);
}
