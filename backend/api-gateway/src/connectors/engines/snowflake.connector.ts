/**
 * Connecteur Snowflake (optionCSV_XLSX.md §7, §8.2 et §8.3), pilote snowflake-sdk, authentification par paire de clés.
 * Pas de transaction en lecture seule : test() refuse un rôle qui a un privilège autre que lecture (§7.2), rôles hérités
 * et PUBLIC compris ; les rôles secondaires sont désactivés à chaque requête. Chaque requête tourne dans BEGIN … ROLLBACK
 * avec STATEMENT_TIMEOUT_IN_SECONDS. Validation à blanc : EXPLAIN.
 * shortcut: non testé sur un compte réel (pas de compte d'essai) ; tests unitaires sur les contrôles seulement.
 */
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Connection } from 'snowflake-sdk';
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

type Row = Record<string, unknown>;
interface SnowflakePool {
  use<U>(work: (connection: Connection) => Promise<U>): Promise<U>;
  drain(): Promise<void>;
  clear(): Promise<void>;
}

/** Identifiant de compte (« orga-compte » ou « locator.region.cloud ») : l'hôte en est déduit, jamais saisi. */
export function snowflakeAccount(value: unknown): string {
  const account = String(value || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,254}(\.[A-Za-z0-9_-]{1,64}){0,2}$/.test(account)) {
    throw new BadRequestException('Snowflake : identifiant de compte invalide (ex. « monorga-moncompte »).');
  }
  return account;
}

/** Nom d'objet Snowflake utilisable sans guillemets (rôle, entrepôt, base, schéma). */
export function snowflakeName(value: unknown, label: string): string {
  const name = String(value || '').trim();
  if (!/^[A-Za-z_][A-Za-z0-9_$]{0,254}$/.test(name)) throw new BadRequestException(`Snowflake : ${label} invalide.`);
  return name;
}

// Privilèges de lecture ; tout autre (INSERT, OWNERSHIP, CREATE …, MODIFY, OPERATE, ALL…) fait refuser le rôle.
const READ_PRIVILEGES = new Set(['SELECT', 'USAGE', 'REFERENCES', 'MONITOR', 'READ']);

/** Privilège d'écriture trouvé dans les lignes de SHOW GRANTS TO ROLE, ou undefined. */
export function snowflakeWriteGrant(grants: Row[]): string | undefined {
  const grant = grants.find(
    (row) => String(row.granted_on).toUpperCase() !== 'ROLE' && !READ_PRIVILEGES.has(String(row.privilege).toUpperCase())
  );
  return grant ? `${grant.privilege} sur ${grant.granted_on} ${grant.name}` : undefined;
}

export class SnowflakeConnector implements SqlConnector {
  readonly engine = 'snowflake' as const;
  private readonly poolCache = new Map<string, { pool: SnowflakePool; lastUsed: number }>();

  async test(ctx: ConnectorContext) {
    const role = snowflakeName(ctx.connectionConfig?.role, 'rôle');
    return (await this.pool(ctx)).use(async (connection) => {
      const version = await run(connection, 'SELECT CURRENT_VERSION() AS "version"');
      // Parcours des rôles hérités (USAGE sur un rôle) ; PUBLIC est accordé à tous.
      const seen = new Set<string>();
      const queue = [role.toUpperCase(), 'PUBLIC'];
      while (queue.length && seen.size < 50) {
        const current = queue.shift()!;
        if (seen.has(current)) continue;
        seen.add(current);
        const grants = await run(connection, `SHOW GRANTS TO ROLE "${current.replace(/"/g, '""')}"`);
        const write = snowflakeWriteGrant(grants);
        if (write) {
          throw new BadRequestException(
            `Le rôle ${role} peut écrire (${write}${current !== role.toUpperCase() ? `, hérité de ${current}` : ''}). ` +
              'Snowflake n\'impose pas la lecture seule par transaction : utilisez un rôle avec SELECT et USAGE seulement.'
          );
        }
        for (const grant of grants) if (String(grant.granted_on).toUpperCase() === 'ROLE') queue.push(String(grant.name));
      }
      return { serverVersion: `Snowflake ${version[0]?.version ?? '?'}`, warnings: [] };
    });
  }

  async executeReadOnly(ctx: ConnectorContext, sql: string, opts: { timeoutMs: number }): Promise<ExecuteResult> {
    return this.inTransaction(ctx, opts.timeoutMs, async (connection) => {
      const { rows, columns } = await runWithColumns(connection, sql);
      return { columns, rows: rows.map((row) => normalizeResultRow(row)) };
    });
  }

  async dryRun(ctx: ConnectorContext, sql: string): Promise<DryRunResult> {
    try {
      await this.inTransaction(ctx, Number(process.env.QUERY_TIMEOUT_MS || 30000), (connection) =>
        run(connection, `EXPLAIN USING TEXT ${sql.replace(/;\s*$/, '')}`)
      );
      return { ok: true };
    } catch (e) {
      const sqlState = String((e as { sqlState?: unknown })?.sqlState || '');
      return { ok: false, error: e instanceof Error ? e.message : String(e), sqlError: /^(42|22)/.test(sqlState) };
    }
  }

  async listTables(ctx: ConnectorContext): Promise<ProfiledTable[]> {
    const schema = snowflakeName(ctx.connectionConfig?.schema, 'schéma');
    const rows = await (await this.pool(ctx)).use((connection) =>
      run(
        connection,
        'SELECT TABLE_NAME AS "name", TABLE_TYPE AS "kind" FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME',
        [schema.toUpperCase()]
      )
    );
    return rows.map((row) => ({
      name: `${schema.toUpperCase()}.${row.name}`,
      schema: schema.toUpperCase(),
      tableName: String(row.name),
      type: String(row.kind) === 'VIEW' ? 'view' : 'table'
    }));
  }

  async getColumns(ctx: ConnectorContext, qualifiedTable: string): Promise<ProfiledColumn[]> {
    const schema = snowflakeName(ctx.connectionConfig?.schema, 'schéma').toUpperCase();
    const parts = String(qualifiedTable || '').split('.');
    const table = parts.pop() || '';
    if (!table || (parts.length && parts.join('.') !== schema)) throw new BadRequestException('Table hors du schéma de cette source.');
    const rows = await (await this.pool(ctx)).use((connection) =>
      run(
        connection,
        `SELECT COLUMN_NAME AS "name", DATA_TYPE AS "dataType", IS_NULLABLE AS "nullable" FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
        [schema, table]
      )
    );
    // shortcut: clés primaires et étrangères non lues (SHOW PRIMARY/IMPORTED KEYS) ; à ajouter si la modélisation en a besoin.
    return rows.map((row) => ({
      name: String(row.name),
      dataType: String(row.dataType),
      isNullable: row.nullable === 'YES',
      isPrimaryKey: false,
      isForeignKey: false
    }));
  }

  closeIdle(now = Date.now()) {
    for (const [key, entry] of this.poolCache) {
      if (now - entry.lastUsed > POOL_IDLE_TTL_MS) {
        this.poolCache.delete(key);
        entry.pool.drain().then(() => entry.pool.clear()).catch(() => undefined);
      }
    }
  }

  async closeAll() {
    await Promise.all(Array.from(this.poolCache.values()).map(({ pool }) => pool.drain().then(() => pool.clear()).catch(() => undefined)));
    this.poolCache.clear();
  }

  private async inTransaction<T>(ctx: ConnectorContext, timeoutMs: number, work: (connection: Connection) => Promise<T>): Promise<T> {
    return (await this.pool(ctx)).use(async (connection) => {
      const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
      await run(connection, 'USE SECONDARY ROLES NONE'); // seuls les droits du rôle choisi (vérifiés par test())
      await run(connection, `ALTER SESSION SET STATEMENT_TIMEOUT_IN_SECONDS = ${seconds}, TIMEZONE = 'UTC', WEEK_START = 1`);
      await run(connection, 'BEGIN');
      try {
        return await work(connection);
      } finally {
        await run(connection, 'ROLLBACK').catch(() => undefined);
      }
    });
  }

  private async pool(ctx: ConnectorContext): Promise<SnowflakePool> {
    const cfg = ctx.connectionConfig || {};
    const creds = ctx.credentials || {};
    const account = snowflakeAccount(cfg.account);
    const warehouse = snowflakeName(cfg.warehouse, 'entrepôt');
    const database = snowflakeName(cfg.database, 'base');
    const schema = snowflakeName(cfg.schema, 'schéma');
    const role = snowflakeName(cfg.role, 'rôle');
    const username = String(creds.username || '').trim();
    const privateKey = String(creds.privateKey || '').trim();
    const privateKeyPass = String(creds.privateKeyPass || '') || undefined;
    if (!username || !privateKey.includes('PRIVATE KEY')) {
      throw new BadRequestException('Snowflake : utilisateur et clé privée (PEM) obligatoires ; les mots de passe sont refusés par Snowflake.');
    }

    const key = createHash('sha256').update(JSON.stringify([account, warehouse, database, schema, role, username, privateKey, privateKeyPass || null])).digest('hex');
    const cached = this.poolCache.get(key);
    if (cached) {
      cached.lastUsed = Date.now();
      return cached.pool;
    }
    const snowflake = await import('snowflake-sdk'); // chargé au premier usage du moteur
    snowflake.configure({ logLevel: 'ERROR' });
    const pool = snowflake.createPool(
      { account, username, authenticator: 'SNOWFLAKE_JWT', privateKey, privateKeyPass, warehouse, database, schema, role, application: 'AskMeStudio' },
      { max: 5, min: 0 }
    ) as unknown as SnowflakePool;
    this.poolCache.set(key, { pool, lastUsed: Date.now() });
    return pool;
  }
}

function runWithColumns(connection: Connection, sqlText: string, binds?: string[]): Promise<{ rows: Row[]; columns: string[] }> {
  return new Promise((resolve, reject) => {
    connection.execute({
      sqlText,
      binds,
      complete: (error, statement, rows) => {
        if (error) return reject(error);
        resolve({ rows: (rows || []) as Row[], columns: (statement.getColumns() || []).map((column) => column.getName()) });
      }
    });
  });
}

async function run(connection: Connection, sqlText: string, binds?: string[]): Promise<Row[]> {
  return (await runWithColumns(connection, sqlText, binds)).rows;
}
