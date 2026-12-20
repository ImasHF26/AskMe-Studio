/**
 * Connecteur MySQL / MariaDB (optionCSV_XLSX.md §7 et §8), pilote mysql2.
 * Lecture seule imposée par le serveur (START TRANSACTION READ ONLY … ROLLBACK), délai par session,
 * validation à blanc par EXPLAIN, catalogue lu dans information_schema.
 */
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { resolveDatasourceRuntimeHost } from '../../datasources/datasource-host.policy';
import {
  POOL_IDLE_TTL_MS,
  normalizeResultRow,
  type ConnectorContext,
  type DryRunResult,
  type ExecuteResult,
  type ProfiledColumn,
  type ProfiledTable,
  type SqlConnector
} from '../connector';

export class MysqlConnector implements SqlConnector {
  private readonly poolCache = new Map<string, { pool: Pool; lastUsed: number }>();

  constructor(readonly engine: 'mysql' | 'mariadb') {}

  /** Version du serveur ; refuse MariaDB déclaré comme MySQL (et l'inverse) : le délai ne s'écrit pas pareil. */
  async test(ctx: ConnectorContext) {
    const [rows] = await (await this.pool(ctx)).query<RowDataPacket[]>('SELECT VERSION() AS version').catch((error) => {
      // MySQL 8 (caching_sha2_password) : sans TLS, le mot de passe pourrait être intercepté ; on n'active pas allowPublicKeyRetrieval.
      if (error?.code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED') {
        throw new BadRequestException('Ce serveur MySQL exige une connexion chiffrée pour ce compte : activez SSL/TLS dans la configuration de la source.');
      }
      throw error;
    });
    const serverVersion = String(rows[0]?.version || '');
    const isMariaDb = /mariadb/i.test(serverVersion);
    if (isMariaDb !== (this.engine === 'mariadb')) {
      throw new BadRequestException(
        `Ce serveur est ${isMariaDb ? 'MariaDB' : 'MySQL'} (${serverVersion}) : choisissez le type « ${isMariaDb ? 'MariaDB' : 'MySQL'} ».`
      );
    }
    return { serverVersion, warnings: [] };
  }

  async executeReadOnly(ctx: ConnectorContext, sql: string, opts: { timeoutMs: number }): Promise<ExecuteResult> {
    return this.inReadOnly(ctx, opts.timeoutMs, async (connection) => {
      const [rows, fields] = await connection.query<RowDataPacket[]>(sql);
      return {
        columns: (fields || []).map((field) => field.name),
        rows: rows.map((row) => normalizeResultRow(row as Record<string, unknown>))
      };
    });
  }

  async dryRun(ctx: ConnectorContext, sql: string): Promise<DryRunResult> {
    try {
      await this.inReadOnly(ctx, Number(process.env.QUERY_TIMEOUT_MS || 30000), (connection) =>
        connection.query(`EXPLAIN ${sql.replace(/;\s*$/, '')}`)
      );
      return { ok: true };
    } catch (e) {
      // SQLSTATE 42xxx (syntaxe, colonne inconnue) / 22xxx (donnée) : la requête est fautive, pas la connexion.
      const sqlState = String((e as { sqlState?: unknown })?.sqlState || '');
      return { ok: false, error: e instanceof Error ? e.message : String(e), sqlError: /^(42|22)/.test(sqlState) };
    }
  }

  async listTables(ctx: ConnectorContext): Promise<ProfiledTable[]> {
    const database = this.database(ctx);
    const [rows] = await (await this.pool(ctx)).query<RowDataPacket[]>(
      `SELECT TABLE_NAME AS table_name, TABLE_TYPE AS table_type
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ? AND TABLE_TYPE IN ('BASE TABLE', 'VIEW')
       ORDER BY TABLE_NAME`,
      [database]
    );
    return rows.map((row) => ({
      name: `${database}.${row.table_name}`,
      schema: database,
      tableName: String(row.table_name),
      type: row.table_type === 'VIEW' ? 'view' : 'table'
    }));
  }

  async getColumns(ctx: ConnectorContext, qualifiedTable: string): Promise<ProfiledColumn[]> {
    const database = this.database(ctx);
    const table = this.tableIn(database, qualifiedTable);
    const [rows] = await (await this.pool(ctx)).query<RowDataPacket[]>(
      `SELECT c.COLUMN_NAME AS name, c.DATA_TYPE AS data_type, c.IS_NULLABLE AS is_nullable, c.COLUMN_KEY AS column_key,
              k.REFERENCED_TABLE_SCHEMA AS ref_schema, k.REFERENCED_TABLE_NAME AS ref_table, k.REFERENCED_COLUMN_NAME AS ref_column
       FROM information_schema.COLUMNS c
       LEFT JOIN information_schema.KEY_COLUMN_USAGE k
         ON k.TABLE_SCHEMA = c.TABLE_SCHEMA AND k.TABLE_NAME = c.TABLE_NAME AND k.COLUMN_NAME = c.COLUMN_NAME
        AND k.REFERENCED_TABLE_NAME IS NOT NULL
       WHERE c.TABLE_SCHEMA = ? AND c.TABLE_NAME = ?
       ORDER BY c.ORDINAL_POSITION`,
      [database, table]
    );
    const seen = new Set<string>();
    return rows
      .filter((row) => !seen.has(row.name) && Boolean(seen.add(row.name)))
      .map((row) => ({
        name: String(row.name),
        dataType: String(row.data_type),
        isNullable: row.is_nullable === 'YES',
        isPrimaryKey: row.column_key === 'PRI',
        isForeignKey: Boolean(row.ref_table),
        references: row.ref_table ? { table: `${row.ref_schema}.${row.ref_table}`, column: String(row.ref_column) } : undefined
      }));
  }

  closeIdle(now = Date.now()) {
    for (const [key, entry] of this.poolCache) {
      if (now - entry.lastUsed > POOL_IDLE_TTL_MS) {
        this.poolCache.delete(key);
        entry.pool.end().catch(() => undefined);
      }
    }
  }

  async closeAll() {
    await Promise.all(Array.from(this.poolCache.values()).map(({ pool }) => pool.end().catch(() => undefined)));
    this.poolCache.clear();
  }

  private async inReadOnly<T>(ctx: ConnectorContext, timeoutMs: number, work: (connection: PoolConnection) => Promise<T>): Promise<T> {
    const connection = await (await this.pool(ctx)).getConnection();
    try {
      const ms = Math.max(1, Math.trunc(timeoutMs));
      // Variables de session : remises à chaque emprunt, la connexion revenant au pool.
      await connection.query(
        this.engine === 'mariadb' ? `SET SESSION max_statement_time = ${ms / 1000}` : `SET SESSION max_execution_time = ${ms}`
      );
      await connection.query('START TRANSACTION READ ONLY');
      return await work(connection);
    } finally {
      await connection.query('ROLLBACK').catch(() => undefined);
      connection.release();
    }
  }

  private database(ctx: ConnectorContext): string {
    const database = String(ctx.connectionConfig?.database || '').trim();
    if (!database) throw new BadRequestException(`${this.engine === 'mariadb' ? 'MariaDB' : 'MySQL'} : la base de données est obligatoire.`);
    return database;
  }

  /** « base.table » ou « table » → nom de table, limité à la base de la source. */
  private tableIn(database: string, qualifiedTable: string): string {
    const parts = String(qualifiedTable || '').split('.');
    const table = parts.pop() || '';
    if (!table || (parts.length && parts.join('.') !== database)) {
      throw new BadRequestException('Table hors de la base de cette source.');
    }
    return table;
  }

  private async pool(ctx: ConnectorContext): Promise<Pool> {
    const cfg = ctx.connectionConfig || {};
    const creds = ctx.credentials || {};
    const host = resolveDatasourceRuntimeHost(String(cfg.host || '').trim());
    const port = Number(cfg.port || 3306);
    const database = this.database(ctx);
    const user = String(creds.username || '').trim();
    const password = String(creds.password || '');
    if (!host || !user) throw new BadRequestException('MySQL / MariaDB : hôte et utilisateur obligatoires.');

    const ssl = cfg.ssl ? { rejectUnauthorized: cfg.sslRejectUnauthorized !== false, ...(cfg.sslCa ? { ca: String(cfg.sslCa) } : {}) } : undefined;
    // Le mot de passe et le SSL font partie de la clé : un autre compte ne réutilise jamais un pool authentifié.
    const key = createHash('sha256').update(JSON.stringify([this.engine, host, port, database, user, password, ssl || null])).digest('hex');
    const cached = this.poolCache.get(key);
    if (cached) {
      cached.lastUsed = Date.now();
      return cached.pool;
    }

    const mysql = await import('mysql2/promise'); // chargé au premier usage du moteur
    const pool = mysql.createPool({
      host,
      port,
      user,
      password,
      database,
      ssl,
      connectionLimit: 5,
      connectTimeout: 5000,
      multipleStatements: false,
      // Même forme de résultats que PostgreSQL : DECIMAL et BIGINT en nombres (chaîne si hors de l'intervalle sûr), dates en UTC.
      decimalNumbers: true,
      supportBigNumbers: true,
      bigNumberStrings: false,
      timezone: 'Z'
    });
    pool.on('connection', (connection) => connection.on('error', () => undefined));
    this.poolCache.set(key, { pool, lastUsed: Date.now() });
    return pool;
  }
}
