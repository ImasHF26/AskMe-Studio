/**
 * Registre des connecteurs : type de source → connecteur (optionCSV_XLSX.md §4.4).
 * Les sources importées (csv, excel) arrivent ici avec le type `postgresql` (contexte construit par le serveur).
 */
import { BadRequestException } from '@nestjs/common';
import type { ConnectorContext, SqlConnector } from './connector';
import { renderSql } from './dialect/render';
import { BigQueryConnector } from './engines/bigquery.connector';
import { ClickHouseConnector } from './engines/clickhouse.connector';
import { MysqlConnector } from './engines/mysql.connector';
import { OracleConnector } from './engines/oracle.connector';
import { PostgresConnector } from './engines/postgres.connector';
import { SnowflakeConnector } from './engines/snowflake.connector';
import { SqlServerConnector } from './engines/sqlserver.connector';

const registry = new Map<string, SqlConnector>([
  ['postgresql', new PostgresConnector()],
  ['mysql', new MysqlConnector('mysql')],
  ['mariadb', new MysqlConnector('mariadb')],
  ['sqlserver', new SqlServerConnector()],
  ['oracle', new OracleConnector()],
  ['snowflake', new SnowflakeConnector()],
  ['bigquery', new BigQueryConnector()],
  ['clickhouse', new ClickHouseConnector()]
]);

export function getConnector(type: string | undefined): SqlConnector | undefined {
  return registry.get(String(type || ''));
}

export function allConnectors(): SqlConnector[] {
  return Array.from(registry.values());
}

interface ProfilePayload extends ConnectorContext {
  type: string;
  tableName?: string;
  limit?: number;
}

const quoteAskmeName = (qualified: string) =>
  qualified
    .split('.')
    .map((part) => `"${part.replace(/"/g, '""')}"`)
    .join('.');

/**
 * Profilage par la gateway pour les moteurs dont le connecteur lit le catalogue (tous sauf PostgreSQL).
 * Mêmes réponses que metadata-service. `undefined` : la requête part vers metadata-service (PostgreSQL, MongoDB).
 */
export async function profileWithConnector(path: string, payload: ProfilePayload): Promise<Record<string, unknown> | undefined> {
  const connector = getConnector(payload?.type);
  if (!connector?.listTables || !connector.getColumns) return undefined;

  if (path === '/profile/tables') return { tables: await connector.listTables(payload) };

  // getColumns vérifie aussi que la table appartient à la base de la source.
  const tableName = String(payload.tableName || '');
  const columns = await connector.getColumns(payload, tableName);
  if (!columns.length) throw new BadRequestException(`Table inconnue : ${tableName}.`);
  if (path === '/profile/columns') return { columns };

  const timeoutMs = Number(process.env.QUERY_TIMEOUT_MS || 30000);
  const table = quoteAskmeName(tableName);
  if (path === '/profile/preview') {
    const limit = Math.max(1, Math.min(Number(payload.limit) || 20, 200));
    const sql = renderSql(`SELECT * FROM ${table} LIMIT ${limit}`, connector.engine);
    return { rows: (await connector.executeReadOnly(payload, sql, { timeoutMs })).rows };
  }
  if (path === '/profile/stats') {
    const sql = renderSql(`SELECT COUNT(*) AS count FROM ${table} LIMIT 1`, connector.engine);
    const result = await connector.executeReadOnly(payload, sql, { timeoutMs });
    return {
      rowCount: Number(result.rows[0]?.count || 0),
      columnCount: columns.length,
      summary: `Table ${tableName} profiled successfully.`
    };
  }
  return undefined;
}
