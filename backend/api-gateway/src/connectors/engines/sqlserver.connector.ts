/**
 * Connecteur SQL Server 2016+ / Azure SQL Database (optionCSV_XLSX.md §7 et §8), pilote mssql (tedious).
 * SQL Server n'a pas de transaction en lecture seule : test() refuse un compte qui peut écrire (§7.2),
 * puis chaque requête tourne dans BEGIN TRAN … ROLLBACK avec un délai. Validation à blanc : sp_describe_first_result_set.
 */
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { ConnectionPool, IResult, Request, Transaction } from 'mssql';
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

type Mssql = typeof import('mssql');
/** mssql 12 accepte un délai par requête en 2e argument ; @types/mssql ne le déclare pas. */
type TimedRequest = new (parent: ConnectionPool | Transaction, overrides: { requestTimeout: number }) => Request;

const OBJECT_WRITE = "('INSERT', 'UPDATE', 'DELETE', 'ALTER', 'CONTROL', 'TAKE OWNERSHIP')";
const DATABASE_WRITE = "('INSERT', 'UPDATE', 'DELETE', 'ALTER', 'CONTROL', 'TAKE OWNERSHIP', 'CREATE TABLE', 'ALTER ANY SCHEMA')";

// Droits effectifs du compte : rôle serveur, droits sur la base (db_owner, db_datawriter…), puis table par table.
// Rien n'est concaténé en SQL : les noms du catalogue et de fn_my_permissions n'ont pas la même collation.
// shortcut: fn_my_permissions sur chaque table visible, lent sur des milliers de tables ; passer par sys.database_permissions si besoin.
const WRITE_CHECK_SQL = `
SELECT IS_SRVROLEMEMBER('sysadmin') AS sysadmin,
  (SELECT TOP (1) permission_name FROM fn_my_permissions(NULL, 'DATABASE') WHERE permission_name IN ${DATABASE_WRITE}) AS database_right,
  obj.schema_name, obj.object_name, obj.permission_name AS object_right
FROM (SELECT 1 AS one) base
OUTER APPLY (SELECT TOP (1) s.name AS schema_name, o.name AS object_name, p.permission_name
     FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id
     CROSS APPLY fn_my_permissions(QUOTENAME(s.name) + '.' + QUOTENAME(o.name), 'OBJECT') p
    WHERE o.type IN ('U', 'V') AND p.subentity_name = '' AND p.permission_name IN ${OBJECT_WRITE}) obj`;

export class SqlServerConnector implements SqlConnector {
  readonly engine = 'sqlserver' as const;
  private readonly poolCache = new Map<string, { pool: ConnectionPool; lastUsed: number }>();
  private driver?: Mssql;

  async test(ctx: ConnectorContext) {
    const pool = await this.pool(ctx);
    const version = await pool.request().query("SELECT CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(128)) AS version");
    const serverVersion = `SQL Server ${version.recordset[0]?.version || '?'}`;
    const rights = (await pool.request().query(WRITE_CHECK_SQL)).recordset[0] || {};
    const reason =
      rights.sysadmin === 1
        ? 'membre de sysadmin'
        : rights.database_right
          ? `droit ${rights.database_right} sur la base`
          : rights.object_right
            ? `droit ${rights.object_right} sur ${rights.schema_name}.${rights.object_name}`
            : '';
    if (reason) {
      throw new BadRequestException(
        `Ce compte peut écrire (${reason}). SQL Server n'impose pas la lecture seule par transaction : utilisez un compte membre de db_datareader seulement.`
      );
    }
    return { serverVersion, warnings: [] };
  }

  async executeReadOnly(ctx: ConnectorContext, sql: string, opts: { timeoutMs: number }): Promise<ExecuteResult> {
    const result = await this.inTransaction(ctx, opts.timeoutMs, sql);
    const mssql = await this.load();
    const meta = Object.values(result.recordset?.columns || {}).sort((a, b) => a.index - b.index);
    const bigints = meta.filter((column) => (column.type as unknown) === mssql.BigInt).map((column) => column.name);
    return {
      columns: meta.map((column) => column.name),
      rows: (result.recordset || []).map((row) => {
        // tedious rend BIGINT en texte ; PostgreSQL (int8) en nombre : même forme si la valeur est sûre.
        for (const name of bigints) if (Number.isSafeInteger(Number(row[name]))) row[name] = Number(row[name]);
        return normalizeResultRow(row);
      })
    };
  }

  async dryRun(ctx: ConnectorContext, sql: string): Promise<DryRunResult> {
    try {
      const mssql = await this.load();
      const request = new (mssql.Request as unknown as TimedRequest)(await this.pool(ctx), { requestTimeout: Number(process.env.QUERY_TIMEOUT_MS || 30000) });
      request.input('tsql', mssql.NVarChar(mssql.MAX), sql);
      await request.query('EXEC sp_describe_first_result_set @tsql = @tsql');
      return { ok: true };
    } catch (e) {
      // RequestError : le serveur a refusé la requête (colonne inconnue, syntaxe) ; sinon, problème de connexion.
      return { ok: false, error: e instanceof Error ? e.message : String(e), sqlError: (e as { name?: string })?.name === 'RequestError' };
    }
  }

  async listTables(ctx: ConnectorContext): Promise<ProfiledTable[]> {
    const schema = this.schema(ctx);
    const request = (await this.pool(ctx)).request();
    request.input('schema', schema);
    const { recordset } = await request.query(
      `SELECT TABLE_NAME AS table_name, TABLE_TYPE AS table_type FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = @schema ORDER BY TABLE_NAME`
    );
    return recordset.map((row) => ({
      name: `${schema}.${row.table_name}`,
      schema,
      tableName: String(row.table_name),
      type: row.table_type === 'VIEW' ? 'view' : 'table'
    }));
  }

  async getColumns(ctx: ConnectorContext, qualifiedTable: string): Promise<ProfiledColumn[]> {
    const schema = this.schema(ctx);
    const parts = String(qualifiedTable || '').split('.');
    const table = parts.pop() || '';
    if (!table || (parts.length && parts.join('.') !== schema)) throw new BadRequestException('Table hors du schéma de cette source.');
    const request = (await this.pool(ctx)).request();
    request.input('schema', schema);
    request.input('table', table);
    const { recordset } = await request.query(
      `SELECT c.COLUMN_NAME AS name, c.DATA_TYPE AS data_type, c.IS_NULLABLE AS is_nullable,
              CASE WHEN pk.COLUMN_NAME IS NULL THEN 0 ELSE 1 END AS is_pk,
              fk.ref_schema, fk.ref_table, fk.ref_column
       FROM INFORMATION_SCHEMA.COLUMNS c
       LEFT JOIN (SELECT ku.TABLE_SCHEMA, ku.TABLE_NAME, ku.COLUMN_NAME
                  FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
                  JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE ku
                    ON ku.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND ku.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
                  WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY') pk
         ON pk.TABLE_SCHEMA = c.TABLE_SCHEMA AND pk.TABLE_NAME = c.TABLE_NAME AND pk.COLUMN_NAME = c.COLUMN_NAME
       OUTER APPLY (SELECT TOP (1) OBJECT_SCHEMA_NAME(fkc.referenced_object_id) AS ref_schema,
                           OBJECT_NAME(fkc.referenced_object_id) AS ref_table,
                           COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS ref_column
                    FROM sys.foreign_key_columns fkc
                    WHERE fkc.parent_object_id = OBJECT_ID(QUOTENAME(c.TABLE_SCHEMA) + '.' + QUOTENAME(c.TABLE_NAME))
                      AND COL_NAME(fkc.parent_object_id, fkc.parent_column_id) = c.COLUMN_NAME) fk
       WHERE c.TABLE_SCHEMA = @schema AND c.TABLE_NAME = @table
       ORDER BY c.ORDINAL_POSITION`
    );
    return recordset.map((row) => ({
      name: String(row.name),
      dataType: String(row.data_type),
      isNullable: row.is_nullable === 'YES',
      isPrimaryKey: row.is_pk === 1,
      isForeignKey: Boolean(row.ref_table),
      references: row.ref_table ? { table: `${row.ref_schema}.${row.ref_table}`, column: String(row.ref_column) } : undefined
    }));
  }

  closeIdle(now = Date.now()) {
    for (const [key, entry] of this.poolCache) {
      if (now - entry.lastUsed > POOL_IDLE_TTL_MS) {
        this.poolCache.delete(key);
        entry.pool.close().catch(() => undefined);
      }
    }
  }

  async closeAll() {
    await Promise.all(Array.from(this.poolCache.values()).map(({ pool }) => pool.close().catch(() => undefined)));
    this.poolCache.clear();
  }

  private async inTransaction(ctx: ConnectorContext, timeoutMs: number, sql: string): Promise<IResult<Record<string, unknown>>> {
    const mssql = await this.load();
    const transaction = new mssql.Transaction(await this.pool(ctx));
    await transaction.begin();
    try {
      const request = new (mssql.Request as unknown as TimedRequest)(transaction, { requestTimeout: Math.max(1, Math.trunc(timeoutMs)) });
      return await request.query(sql);
    } finally {
      await transaction.rollback().catch(() => undefined); // déjà annulée si le délai a expiré
    }
  }

  private schema(ctx: ConnectorContext): string {
    return String(ctx.connectionConfig?.schema || 'dbo').trim() || 'dbo';
  }

  private async load(): Promise<Mssql> {
    this.driver ??= await import('mssql'); // chargé au premier usage du moteur
    return this.driver;
  }

  private async pool(ctx: ConnectorContext): Promise<ConnectionPool> {
    const cfg = ctx.connectionConfig || {};
    const creds = ctx.credentials || {};
    const server = resolveDatasourceRuntimeHost(String(cfg.host || '').trim());
    const port = Number(cfg.port || 1433);
    const database = String(cfg.database || '').trim();
    const user = String(creds.username || '').trim();
    const password = String(creds.password || '');
    if (!server || !database || !user) throw new BadRequestException('SQL Server : hôte, base et utilisateur obligatoires.');

    // Chiffrement par défaut (Azure l'exige) ; certificat non vérifié seulement si l'utilisateur l'a demandé.
    const encrypt = cfg.ssl !== false;
    const trustServerCertificate = cfg.sslRejectUnauthorized === false;
    const ca = cfg.sslCa ? String(cfg.sslCa) : undefined;
    // Le mot de passe et le chiffrement font partie de la clé : un autre compte ne réutilise jamais un pool authentifié.
    const key = createHash('sha256').update(JSON.stringify([server, port, database, user, password, encrypt, trustServerCertificate, ca || null])).digest('hex');
    const cached = this.poolCache.get(key);
    if (cached) {
      cached.lastUsed = Date.now();
      return cached.pool;
    }

    const mssql = await this.load();
    const pool = new mssql.ConnectionPool({
      server,
      port,
      database,
      user,
      password,
      connectionTimeout: 5000,
      requestTimeout: Number(process.env.QUERY_TIMEOUT_MS || 30000),
      pool: { max: 5, min: 0, idleTimeoutMillis: 30000 },
      options: { encrypt, trustServerCertificate, useUTC: true, ...(ca ? { cryptoCredentialsDetails: { ca } } : {}) }
    });
    pool.on('error', () => undefined);
    await pool.connect();
    this.poolCache.set(key, { pool, lastUsed: Date.now() });
    return pool;
  }
}
