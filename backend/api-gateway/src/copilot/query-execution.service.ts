import { createHash } from 'node:crypto';
import { BadRequestException, Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, types } from 'pg';
import type { DatasourceResolvedContext } from '../datasources/datasource-manager.service';
import { SqlSecurityGuardService } from './sql-security-guard.service';
import { buildPgSslOptions, resolveDatasourceRuntimeHost } from '../datasources/datasource-host.policy';

// pg renvoie int8 (COUNT, SUM d'entiers) et NUMERIC sous forme de chaînes : on les convertit en nombres.
// int8 hors de l'intervalle sûr de JavaScript reste une chaîne pour ne pas perdre de précision.
types.setTypeParser(20, (value) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
});
types.setTypeParser(1700, (value) => Number(value)); // numeric : ~15 chiffres significatifs

const POOL_IDLE_TTL_MS = 10 * 60 * 1000;

export interface SqlExecutionRawResult {
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
  executionMs: number;
}

@Injectable()
export class QueryExecutionService implements OnModuleDestroy {
  private readonly poolCache = new Map<string, { pool: Pool; lastUsed: number }>();
  private readonly sweeper = setInterval(() => this.closeIdlePools(), 60_000);

  constructor(private readonly sqlGuard: SqlSecurityGuardService) {
    this.sweeper.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.sweeper);
    await Promise.all(Array.from(this.poolCache.values()).map(({ pool }) => pool.end().catch(() => undefined)));
    this.poolCache.clear();
  }

  /** Ferme les pools inutilisés depuis 10 min (sources supprimées, mots de passe changés…). */
  closeIdlePools(now = Date.now()) {
    for (const [key, entry] of this.poolCache) {
      if (now - entry.lastUsed > POOL_IDLE_TTL_MS) {
        this.poolCache.delete(key);
        entry.pool.end().catch(() => undefined);
      }
    }
  }

  private getCachedPool(context: DatasourceResolvedContext): Pool {
    const cfg = context.connectionConfig || {};
    const creds = context.credentials || {};
    const host = this.normalizeDatasourceRuntimeHost(String(cfg.host || '').trim());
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

    const pool = this.newDatasourcePostgresPool(context);
    // Une connexion inactive coupée par le serveur ne doit pas faire tomber la gateway.
    pool.on('error', () => undefined);
    this.poolCache.set(cacheKey, { pool, lastUsed: Date.now() });
    return pool;
  }

  async executePostgresQuery(
    context: DatasourceResolvedContext,
    sql: string,
    params: unknown[] = []
  ): Promise<SqlExecutionRawResult> {
    const startedAt = Date.now();
    const pool = this.getCachedPool(context);
    const client = await pool.connect();
    const timeoutMs = Number(process.env.QUERY_TIMEOUT_MS || 30000);

    try {
      await client.query('BEGIN TRANSACTION READ ONLY');
      await client.query(`SET LOCAL statement_timeout = ${Math.trunc(timeoutMs)}`);

      const schema = String(context.connectionConfig?.schema || '').trim();
      if (schema) {
        this.sqlGuard.assertSafeDatasourceSchema(schema);
        await client.query(`SET LOCAL search_path TO ${this.sqlGuard.quoteSqlIdentifier(schema)}, public`);
      }

      const result = await client.query(sql, params);
      const columns = result.fields.map((field) => field.name);
      const rows = result.rows.map((row) => this.normalizeResultRow(row));

      return {
        columns,
        rows,
        executionMs: Date.now() - startedAt
      };
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
  }

  /**
   * Valide le SQL contre la base réelle sans renvoyer de lignes (EXPLAIN sans ANALYZE n'exécute rien).
   * `sqlError` distingue une erreur de la requête (colonne inconnue, syntaxe, type : codes 42xxx/22xxx)
   * d'un problème de connexion, qui ne doit pas faire rejeter le SQL.
   */
  async dryRun(
    context: DatasourceResolvedContext,
    sql: string
  ): Promise<{ ok: true } | { ok: false; error: string; sqlError: boolean }> {
    try {
      await this.executePostgresQuery(context, `EXPLAIN ${sql.replace(/;\s*$/, '')}`);
      return { ok: true };
    } catch (e) {
      const code = String((e as { code?: unknown })?.code || '');
      return { ok: false, error: e instanceof Error ? e.message : String(e), sqlError: /^(42|22)/.test(code) };
    }
  }

  newDatasourcePostgresPool(context: DatasourceResolvedContext): Pool {
    const cfg = context.connectionConfig || {};
    const creds = context.credentials || {};
    const host = this.normalizeDatasourceRuntimeHost(String(cfg.host || '').trim());
    const database = String(cfg.database || '').trim();
    const user = String(creds.username || '').trim();
    const password = String(creds.password || '').trim();
    const port = Number(cfg.port || 5432);

    if (!host || !database || !user) {
      throw new BadRequestException('PostgreSQL execution requires host, database, and username.');
    }

    return new Pool({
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
  }

  normalizeDatasourceRuntimeHost(host: string): string {
    return resolveDatasourceRuntimeHost(host);
  }


  normalizeResultRow(row: Record<string, unknown>): Record<string, string | number | null> {
    return Object.fromEntries(
      Object.entries(row).map(([key, value]) => {
        if (value instanceof Date) return [key, value.toISOString()];
        if (typeof value === 'number' || typeof value === 'string') return [key, value];
        if (typeof value === 'bigint') return [key, Number(value)];
        if (value === null || value === undefined) return [key, null];
        return [key, String(value)];
      })
    );
  }
}
