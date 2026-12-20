/**
 * Connecteur PostgreSQL (et sources importées, servies par PostgreSQL).
 * Code déplacé depuis QueryExecutionService, sans changement de comportement.
 */
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Pool, PoolClient, types } from 'pg';
import { buildPgSslOptions, resolveDatasourceRuntimeHost } from '../../datasources/datasource-host.policy';
import {
  POOL_IDLE_TTL_MS,
  normalizeResultRow,
  type ConnectorContext,
  type DryRunResult,
  type ExecuteResult,
  type SqlConnector
} from '../connector';

// pg renvoie int8 (COUNT, SUM d'entiers) et NUMERIC sous forme de chaînes : on les convertit en nombres.
// int8 hors de l'intervalle sûr de JavaScript reste une chaîne pour ne pas perdre de précision.
types.setTypeParser(20, (value) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
});
types.setTypeParser(1700, (value) => Number(value)); // numeric : ~15 chiffres significatifs

const quoteIdent = (value: string) => `"${value.replace(/"/g, '""')}"`;

// Connexions déjà préparées. CockroachDB trie les NULL en premier en ASC : on l'aligne sur PostgreSQL.
const preparedClients = new WeakSet<object>();
async function prepareSession(client: PoolClient) {
  if (preparedClients.has(client)) return;
  const { rows } = await client.query('SELECT version() AS v');
  if (/CockroachDB/i.test(String(rows[0]?.v || ''))) await client.query('SET null_ordered_last = true');
  preparedClients.add(client);
}

export class PostgresConnector implements SqlConnector {
  readonly engine = 'postgresql' as const;
  readonly poolCache = new Map<string, { pool: Pool; lastUsed: number }>();

  async test(ctx: ConnectorContext) {
    const result = await this.executeReadOnly(ctx, 'SELECT version() AS version', { timeoutMs: 10_000 });
    return { serverVersion: String(result.rows[0]?.version || ''), warnings: [] };
  }

  async executeReadOnly(ctx: ConnectorContext, sql: string, opts: { timeoutMs: number }): Promise<ExecuteResult> {
    const client = await this.getCachedPool(ctx).connect();
    try {
      await prepareSession(client);
      await client.query('BEGIN TRANSACTION READ ONLY');
      await client.query(`SET LOCAL statement_timeout = ${Math.trunc(opts.timeoutMs)}`);

      const schema = String(ctx.connectionConfig?.schema || '').trim();
      if (schema) {
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema)) throw new BadRequestException('Invalid PostgreSQL schema name.');
        await client.query(`SET LOCAL search_path TO ${quoteIdent(schema)}, public`);
      }

      const result = await client.query(sql);
      return { columns: result.fields.map((field) => field.name), rows: result.rows.map(normalizeResultRow) };
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
  }

  /**
   * EXPLAIN sans ANALYZE n'exécute rien. `sqlError` distingue une erreur de la requête (codes 42xxx/22xxx)
   * d'un problème de connexion, qui ne doit pas faire rejeter le SQL.
   */
  async dryRun(ctx: ConnectorContext, sql: string): Promise<DryRunResult> {
    try {
      await this.executeReadOnly(ctx, `EXPLAIN ${sql.replace(/;\s*$/, '')}`, {
        timeoutMs: Number(process.env.QUERY_TIMEOUT_MS || 30000)
      });
      return { ok: true };
    } catch (e) {
      const code = String((e as { code?: unknown })?.code || '');
      return { ok: false, error: e instanceof Error ? e.message : String(e), sqlError: /^(42|22)/.test(code) };
    }
  }

  /** Ferme les pools inutilisés depuis 10 min (sources supprimées, mots de passe changés…). */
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

  private getCachedPool(ctx: ConnectorContext): Pool {
    const cfg = ctx.connectionConfig || {};
    const creds = ctx.credentials || {};
    const host = resolveDatasourceRuntimeHost(String(cfg.host || '').trim());
    const database = String(cfg.database || '').trim();
    const user = String(creds.username || '').trim();
    const password = String(creds.password || '').trim();
    const port = Number(cfg.port || 5432);

    // Le mot de passe et le SSL font partie de la clé : sinon un autre compte réutiliserait un pool déjà authentifié.
    const cacheKey = createHash('sha256').update(JSON.stringify([host, port, database, user, password, buildPgSslOptions(cfg) || null])).digest('hex');
    const existing = this.poolCache.get(cacheKey);
    if (existing) {
      existing.lastUsed = Date.now();
      return existing.pool;
    }

    if (!host || !database || !user) {
      throw new BadRequestException('PostgreSQL execution requires host, database, and username.');
    }
    const pool = new Pool({
      host,
      port,
      database,
      user,
      password,
      ssl: buildPgSslOptions(cfg),
      max: 5,
      idleTimeoutMillis: 60_000,
      connectionTimeoutMillis: 5000,
      statement_timeout: Number(process.env.QUERY_TIMEOUT_MS || 30000)
    });
    // Une connexion inactive coupée par le serveur ne doit pas faire tomber la gateway.
    pool.on('error', () => undefined);
    this.poolCache.set(cacheKey, { pool, lastUsed: Date.now() });
    return pool;
  }
}
