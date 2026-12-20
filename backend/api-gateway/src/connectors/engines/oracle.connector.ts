/**
 * Connecteur Oracle 12c+ (optionCSV_XLSX.md §7 et §8), pilote oracledb en mode Thin (100 % JavaScript).
 * Lecture seule imposée par le serveur (SET TRANSACTION READ ONLY … ROLLBACK), délai par appel (callTimeout),
 * validation à blanc par SELECT * FROM (…) WHERE 1 = 0 (EXPLAIN PLAN écrirait dans PLAN_TABLE).
 * Base = nom de service ; schéma = propriétaire des tables (par défaut l'utilisateur, en majuscules).
 */
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Connection, Pool } from 'oracledb';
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

type OracleDb = typeof import('oracledb');
type Row = Record<string, unknown>;

// Nom de propriétaire Oracle (sans guillemets) : on le place ensuite dans ALTER SESSION.
const OWNER = /^[A-Za-z][A-Za-z0-9_$#]{0,127}$/;

export class OracleConnector implements SqlConnector {
  readonly engine = 'oracle' as const;
  private readonly poolCache = new Map<string, { pool: Pool; lastUsed: number }>();
  private driver?: OracleDb;

  async test(ctx: ConnectorContext) {
    const connection = await (await this.pool(ctx)).getConnection();
    try {
      return { serverVersion: `Oracle ${connection.oracleServerVersionString}`, warnings: [] };
    } finally {
      await connection.close();
    }
  }

  async executeReadOnly(ctx: ConnectorContext, sql: string, opts: { timeoutMs: number }): Promise<ExecuteResult> {
    return this.inReadOnly(ctx, opts.timeoutMs, async (connection, oracledb) => {
      const result = await connection.execute<Row>(sql, [], { outFormat: oracledb.OUT_FORMAT_OBJECT });
      return {
        columns: (result.metaData || []).map((column) => column.name),
        rows: (result.rows || []).map((row) => normalizeResultRow(row))
      };
    });
  }

  async dryRun(ctx: ConnectorContext, sql: string): Promise<DryRunResult> {
    try {
      await this.inReadOnly(ctx, Number(process.env.QUERY_TIMEOUT_MS || 30000), (connection) =>
        connection.execute(`SELECT * FROM (${sql.replace(/;\s*$/, '')}) WHERE 1 = 0`)
      );
      return { ok: true };
    } catch (e) {
      // ORA-00900 à ORA-01999 : erreurs de la requête (syntaxe, identifiant, conversion) ; le reste : connexion, droits, réseau.
      const errorNum = Number((e as { errorNum?: unknown })?.errorNum || 0);
      return { ok: false, error: e instanceof Error ? e.message : String(e), sqlError: errorNum >= 900 && errorNum < 2000 };
    }
  }

  async listTables(ctx: ConnectorContext): Promise<ProfiledTable[]> {
    const owner = this.owner(ctx);
    const rows = await this.catalog(
      ctx,
      `SELECT TABLE_NAME AS "name", 'table' AS "kind" FROM ALL_TABLES WHERE OWNER = :owner
       UNION ALL SELECT VIEW_NAME, 'view' FROM ALL_VIEWS WHERE OWNER = :owner
       ORDER BY 1`,
      { owner }
    );
    return rows.map((row) => ({
      name: `${owner}.${row.name}`,
      schema: owner,
      tableName: String(row.name),
      type: row.kind === 'view' ? 'view' : 'table'
    }));
  }

  async getColumns(ctx: ConnectorContext, qualifiedTable: string): Promise<ProfiledColumn[]> {
    const owner = this.owner(ctx);
    const parts = String(qualifiedTable || '').split('.');
    const table = parts.pop() || '';
    if (!table || (parts.length && parts.join('.') !== owner)) throw new BadRequestException('Table hors du schéma de cette source.');
    const rows = await this.catalog(
      ctx,
      `SELECT c.COLUMN_NAME AS "name", c.DATA_TYPE AS "dataType", c.NULLABLE AS "nullable",
              (SELECT COUNT(*) FROM ALL_CONSTRAINTS k JOIN ALL_CONS_COLUMNS kc ON kc.OWNER = k.OWNER AND kc.CONSTRAINT_NAME = k.CONSTRAINT_NAME
                WHERE k.OWNER = c.OWNER AND k.TABLE_NAME = c.TABLE_NAME AND k.CONSTRAINT_TYPE = 'P' AND kc.COLUMN_NAME = c.COLUMN_NAME) AS "pk",
              (SELECT MIN(rc.OWNER || '.' || rc.TABLE_NAME || '|' || rc.COLUMN_NAME)
                 FROM ALL_CONSTRAINTS f
                 JOIN ALL_CONS_COLUMNS fc ON fc.OWNER = f.OWNER AND fc.CONSTRAINT_NAME = f.CONSTRAINT_NAME
                 JOIN ALL_CONS_COLUMNS rc ON rc.OWNER = f.R_OWNER AND rc.CONSTRAINT_NAME = f.R_CONSTRAINT_NAME AND rc.POSITION = fc.POSITION
                WHERE f.OWNER = c.OWNER AND f.TABLE_NAME = c.TABLE_NAME AND f.CONSTRAINT_TYPE = 'R' AND fc.COLUMN_NAME = c.COLUMN_NAME) AS "ref"
       FROM ALL_TAB_COLUMNS c
       WHERE c.OWNER = :owner AND c.TABLE_NAME = :tbl
       ORDER BY c.COLUMN_ID`,
      { owner, tbl: table }
    );
    return rows.map((row) => {
      const [refTable, refColumn] = row.ref ? String(row.ref).split('|') : [];
      return {
        name: String(row.name),
        dataType: String(row.dataType),
        isNullable: row.nullable === 'Y',
        isPrimaryKey: Number(row.pk) > 0,
        isForeignKey: Boolean(refTable),
        references: refTable ? { table: refTable, column: refColumn } : undefined
      };
    });
  }

  closeIdle(now = Date.now()) {
    for (const [key, entry] of this.poolCache) {
      if (now - entry.lastUsed > POOL_IDLE_TTL_MS) {
        this.poolCache.delete(key);
        entry.pool.close(0).catch(() => undefined);
      }
    }
  }

  async closeAll() {
    await Promise.all(Array.from(this.poolCache.values()).map(({ pool }) => pool.close(0).catch(() => undefined)));
    this.poolCache.clear();
  }

  private async catalog(ctx: ConnectorContext, sql: string, binds: Record<string, string>): Promise<Row[]> {
    const oracledb = await this.load();
    const connection = await (await this.pool(ctx)).getConnection();
    try {
      return (await connection.execute<Row>(sql, binds, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows || [];
    } finally {
      await connection.close();
    }
  }

  private async inReadOnly<T>(ctx: ConnectorContext, timeoutMs: number, work: (connection: Connection, oracledb: OracleDb) => Promise<T>): Promise<T> {
    const oracledb = await this.load();
    const connection = await (await this.pool(ctx)).getConnection();
    try {
      await connection.execute('SET TRANSACTION READ ONLY'); // première instruction de la transaction
      connection.callTimeout = Math.max(1, Math.trunc(timeoutMs));
      return await work(connection, oracledb);
    } finally {
      connection.callTimeout = 0;
      await connection.rollback().catch(() => undefined);
      await connection.close().catch(() => undefined);
    }
  }

  private owner(ctx: ConnectorContext): string {
    const owner = String(ctx.connectionConfig?.schema || '').trim() || String(ctx.credentials?.username || '').trim().toUpperCase();
    if (!OWNER.test(owner)) throw new BadRequestException('Oracle : propriétaire (schéma) invalide.');
    return owner;
  }

  private async load(): Promise<OracleDb> {
    this.driver ??= await import('oracledb'); // chargé au premier usage du moteur
    return this.driver;
  }

  private async pool(ctx: ConnectorContext): Promise<Pool> {
    const cfg = ctx.connectionConfig || {};
    const creds = ctx.credentials || {};
    const host = resolveDatasourceRuntimeHost(String(cfg.host || '').trim());
    const port = Number(cfg.port || 1521);
    const service = String(cfg.database || '').trim();
    const user = String(creds.username || '').trim();
    const password = String(creds.password || '');
    if (!host || !service || !user) throw new BadRequestException('Oracle : hôte, nom de service et utilisateur obligatoires.');
    if (!/^[A-Za-z0-9_.$-]+$/.test(service)) throw new BadRequestException('Oracle : nom de service invalide.');
    const owner = this.owner(ctx);
    const tcps = Boolean(cfg.ssl);

    // Le mot de passe fait partie de la clé : un autre compte ne réutilise jamais un pool authentifié.
    const key = createHash('sha256').update(JSON.stringify([host, port, service, user, password, owner, tcps])).digest('hex');
    const cached = this.poolCache.get(key);
    if (cached) {
      cached.lastUsed = Date.now();
      return cached.pool;
    }

    const oracledb = await this.load();
    const pool = await oracledb.createPool({
      user,
      password,
      connectString: `${tcps ? 'tcps://' : ''}${host}:${port}/${service}`,
      poolMin: 0,
      poolMax: 5,
      poolIncrement: 1,
      connectTimeout: 5,
      // Chaque session : schéma courant (requêtes sans préfixe), dates en ISO (comparaisons '2024-03-01'), fuseau UTC.
      sessionCallback: async (connection: Connection, _tag: string, done: (error?: Error) => void) => {
        try {
          await connection.execute(
            `ALTER SESSION SET CURRENT_SCHEMA = "${owner}" NLS_DATE_FORMAT = 'YYYY-MM-DD' ` +
              `NLS_TIMESTAMP_FORMAT = 'YYYY-MM-DD HH24:MI:SS.FF' TIME_ZONE = '+00:00'`
          );
          done();
        } catch (error) {
          done(error as Error);
        }
      }
    });
    this.poolCache.set(key, { pool, lastUsed: Date.now() });
    return pool;
  }
}
