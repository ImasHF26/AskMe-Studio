/**
 * Connecteur ClickHouse (optionCSV_XLSX.md §7 et §8), client HTTP(S) officiel @clickhouse/client.
 * Lecture seule : réglage readonly = 2 sur chaque requête (écriture interdite, réglages permis : join_use_nulls,
 * max_execution_time). Validation à blanc par EXPLAIN. Catalogue lu dans system.tables / system.columns.
 */
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { ClickHouseClient } from '@clickhouse/client';
import { resolveDatasourceRuntimeHost } from '../../datasources/datasource-host.policy';
import {
  POOL_IDLE_TTL_MS,
  normalizeResultRow,
  type ConnectorContext,
  type DryRunResult,
  type ExecuteResult,
  type ProfiledColumn,
  type ProfiledTable,
  type ResultRow,
  type SqlConnector
} from '../connector';

type Meta = { name: string; type: string };

/** Type ClickHouse sans enveloppe Nullable(…) / LowCardinality(…). */
const baseType = (type: string): string => {
  const inner = /^(?:Nullable|LowCardinality)\((.*)\)$/.exec(type);
  return inner ? baseType(inner[1]) : type;
};

/** Valeurs JSON de ClickHouse → forme commune (entiers 64 bits et décimaux en nombre, dates en ISO UTC). */
export function normalizeClickHouseRow(row: Record<string, unknown>, meta: Meta[]): ResultRow {
  const out: Record<string, unknown> = { ...row };
  for (const { name, type } of meta) {
    const value = out[name];
    if (value === null || value === undefined) continue;
    const base = baseType(type);
    if (/^(U?Int(64|128|256)|Decimal)/.test(base)) {
      const number = Number(value);
      if (Number.isFinite(number) && (!/Int/.test(base) || Number.isSafeInteger(number))) out[name] = number;
    } else if (/^Date(32)?$/.test(base)) {
      out[name] = `${value}T00:00:00.000Z`;
    } else if (/^DateTime/.test(base)) {
      out[name] = new Date(`${String(value).replace(' ', 'T')}Z`).toISOString(); // le connecteur force le fuseau UTC
    }
  }
  return normalizeResultRow(out);
}

export class ClickHouseConnector implements SqlConnector {
  readonly engine = 'clickhouse' as const;
  private readonly clientCache = new Map<string, { client: ClickHouseClient; lastUsed: number }>();

  async test(ctx: ConnectorContext) {
    const rows = await this.select(ctx, 'SELECT version() AS version', 10000);
    return { serverVersion: `ClickHouse ${rows.rows[0]?.version ?? '?'}`, warnings: [] };
  }

  async executeReadOnly(ctx: ConnectorContext, sql: string, opts: { timeoutMs: number }): Promise<ExecuteResult> {
    return this.select(ctx, sql, opts.timeoutMs);
  }

  async dryRun(ctx: ConnectorContext, sql: string): Promise<DryRunResult> {
    try {
      await this.select(ctx, `EXPLAIN ${sql.replace(/;\s*$/, '')}`, Number(process.env.QUERY_TIMEOUT_MS || 30000));
      return { ok: true };
    } catch (e) {
      // Erreur renvoyée par le serveur (code numérique : identifiant inconnu, syntaxe…) ; sinon réseau ou authentification.
      const code = String((e as { code?: unknown })?.code ?? '');
      return { ok: false, error: e instanceof Error ? e.message : String(e), sqlError: /^\d+$/.test(code) && !['516', '192', '497'].includes(code) };
    }
  }

  async listTables(ctx: ConnectorContext): Promise<ProfiledTable[]> {
    const database = this.database(ctx);
    const { rows } = await this.select(
      ctx,
      'SELECT name, engine FROM system.tables WHERE database = {db:String} AND NOT is_temporary ORDER BY name',
      30000,
      { db: database }
    );
    return rows.map((row) => ({
      name: `${database}.${row.name}`,
      schema: database,
      tableName: String(row.name),
      type: /View/.test(String(row.engine)) ? 'view' : 'table'
    }));
  }

  async getColumns(ctx: ConnectorContext, qualifiedTable: string): Promise<ProfiledColumn[]> {
    const database = this.database(ctx);
    const parts = String(qualifiedTable || '').split('.');
    const table = parts.pop() || '';
    if (!table || (parts.length && parts.join('.') !== database)) throw new BadRequestException('Table hors de la base de cette source.');
    const { rows } = await this.select(
      ctx,
      'SELECT name, type, is_in_primary_key FROM system.columns WHERE database = {db:String} AND table = {tbl:String} ORDER BY position',
      30000,
      { db: database, tbl: table }
    );
    // ClickHouse n'a pas de clés étrangères ; la « clé primaire » est la clé de tri.
    return rows.map((row) => ({
      name: String(row.name),
      dataType: baseType(String(row.type)),
      isNullable: String(row.type).startsWith('Nullable('),
      isPrimaryKey: Number(row.is_in_primary_key) === 1,
      isForeignKey: false
    }));
  }

  closeIdle(now = Date.now()) {
    for (const [key, entry] of this.clientCache) {
      if (now - entry.lastUsed > POOL_IDLE_TTL_MS) {
        this.clientCache.delete(key);
        entry.client.close().catch(() => undefined);
      }
    }
  }

  async closeAll() {
    await Promise.all(Array.from(this.clientCache.values()).map(({ client }) => client.close().catch(() => undefined)));
    this.clientCache.clear();
  }

  private async select(ctx: ConnectorContext, sql: string, timeoutMs: number, params?: Record<string, string>): Promise<ExecuteResult> {
    const client = await this.client(ctx);
    const seconds = Math.max(1, Math.ceil(timeoutMs / 1000));
    const result = await client
      .query({
        query: sql,
        query_params: params,
        format: 'JSON',
        clickhouse_settings: {
          readonly: '2',
          max_execution_time: seconds,
          join_use_nulls: 1, // LEFT JOIN sans correspondance : NULL comme en PostgreSQL
          session_timezone: 'UTC'
        }
      })
      .catch((error) => {
        // Compte en readonly = 1 : aucun réglage n'est modifiable, même pas le délai.
        if (String(error?.code) === '164' && /Cannot modify/i.test(String(error?.message))) {
          throw new BadRequestException('Ce compte ClickHouse est en readonly = 1 : passez-le en readonly = 2 (lecture seule, réglages autorisés).');
        }
        throw error;
      });
    const json = await result.json<Record<string, unknown>>();
    const meta = (json.meta || []) as Meta[];
    return { columns: meta.map((column) => column.name), rows: json.data.map((row) => normalizeClickHouseRow(row, meta)) };
  }

  private database(ctx: ConnectorContext): string {
    const database = String(ctx.connectionConfig?.database || '').trim() || 'default';
    if (!/^[A-Za-z0-9_]+$/.test(database)) throw new BadRequestException('ClickHouse : nom de base invalide.');
    return database;
  }

  private async client(ctx: ConnectorContext): Promise<ClickHouseClient> {
    const cfg = ctx.connectionConfig || {};
    const creds = ctx.credentials || {};
    const host = resolveDatasourceRuntimeHost(String(cfg.host || '').trim());
    const https = Boolean(cfg.ssl);
    const port = Number(cfg.port || (https ? 8443 : 8123));
    const database = this.database(ctx);
    const username = String(creds.username || '').trim() || 'default';
    const password = String(creds.password || '');
    if (!host) throw new BadRequestException('ClickHouse : hôte obligatoire.');

    const key = createHash('sha256').update(JSON.stringify([host, port, https, database, username, password])).digest('hex');
    const cached = this.clientCache.get(key);
    if (cached) {
      cached.lastUsed = Date.now();
      return cached.client;
    }
    const { createClient } = await import('@clickhouse/client'); // chargé au premier usage du moteur
    const client = createClient({
      url: `${https ? 'https' : 'http'}://${host.includes(':') ? `[${host}]` : host}:${port}`,
      username,
      password,
      database,
      request_timeout: Number(process.env.QUERY_TIMEOUT_MS || 30000) + 5000,
      max_open_connections: 5
    });
    this.clientCache.set(key, { client, lastUsed: Date.now() });
    return client;
  }
}
