/**
 * Connecteur Google BigQuery (optionCSV_XLSX.md §7 et §8), client @google-cloud/bigquery, compte de service (clé JSON).
 * Pas de transaction : le compte doit n'avoir que BigQuery Data Viewer + Job User (documenté, non vérifié ici).
 * Chaque requête : plafond d'octets facturés (maximumBytesBilled) et délai (jobTimeoutMs). Validation à blanc : dryRun (gratuit).
 * shortcut: non testé sur un projet réel (pas de compte d'essai) ; tests unitaires sur la normalisation seulement.
 */
import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { BigQuery, Query } from '@google-cloud/bigquery';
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

const DEFAULT_MAX_BYTES_BILLED = 1_000_000_000; // 1 Go par requête

/** Valeurs du client BigQuery → forme commune (dates en ISO UTC, NUMERIC en nombre). */
export function normalizeBigQueryValue(value: unknown): unknown {
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  const inner = (value as { value?: unknown }).value;
  if (typeof inner === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(inner)) return `${inner}T00:00:00.000Z`; // DATE
    if (/^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(inner)) return new Date(`${inner}Z`).toISOString(); // DATETIME (sans fuseau)
    if (/^\d{4}-\d{2}-\d{2}T/.test(inner)) return new Date(inner).toISOString(); // TIMESTAMP
    const number = Number(inner);
    return Number.isFinite(number) ? number : inner;
  }
  if (typeof (value as { toFixed?: unknown }).toFixed === 'function') return Number(String(value)); // NUMERIC / BIGNUMERIC (Big)
  return JSON.stringify(value);
}

export function normalizeBigQueryRow(row: Record<string, unknown>): ResultRow {
  return normalizeResultRow(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, normalizeBigQueryValue(value)])));
}

export class BigQueryConnector implements SqlConnector {
  readonly engine = 'bigquery' as const;
  private readonly clientCache = new Map<string, { client: BigQuery; lastUsed: number }>();

  async test(ctx: ConnectorContext) {
    const { project, dataset, location } = this.target(ctx);
    const [metadata] = await (await this.client(ctx)).dataset(dataset, { projectId: project }).getMetadata();
    return { serverVersion: `BigQuery (${metadata?.location || location || 'région par défaut'})`, warnings: [] };
  }

  async executeReadOnly(ctx: ConnectorContext, sql: string, opts: { timeoutMs: number }): Promise<ExecuteResult> {
    const [job] = await (await this.client(ctx)).createQueryJob(this.query(ctx, sql, opts.timeoutMs));
    const [rows, , response] = await job.getQueryResults({ timeoutMs: opts.timeoutMs });
    const fields = (response as { schema?: { fields?: Array<{ name?: string }> } } | undefined)?.schema?.fields || [];
    return {
      columns: fields.map((field) => String(field.name)),
      rows: (rows as Record<string, unknown>[]).map(normalizeBigQueryRow)
    };
  }

  async dryRun(ctx: ConnectorContext, sql: string): Promise<DryRunResult> {
    try {
      await (await this.client(ctx)).createQueryJob({ ...this.query(ctx, sql, 30000), dryRun: true });
      return { ok: true };
    } catch (e) {
      // 400 invalidQuery : la requête est fautive ; 401 / 403 / réseau : la connexion.
      const code = Number((e as { code?: unknown })?.code || 0);
      return { ok: false, error: e instanceof Error ? e.message : String(e), sqlError: code === 400 };
    }
  }

  async listTables(ctx: ConnectorContext): Promise<ProfiledTable[]> {
    const { project, dataset } = this.target(ctx);
    const rows = await this.catalog(ctx, `SELECT table_name, table_type FROM \`${project}.${dataset}\`.INFORMATION_SCHEMA.TABLES ORDER BY table_name`);
    return rows.map((row) => ({
      name: `${dataset}.${row.table_name}`,
      schema: dataset,
      tableName: String(row.table_name),
      type: String(row.table_type) === 'VIEW' ? 'view' : 'table'
    }));
  }

  async getColumns(ctx: ConnectorContext, qualifiedTable: string): Promise<ProfiledColumn[]> {
    const { project, dataset } = this.target(ctx);
    const parts = String(qualifiedTable || '').split('.');
    const table = parts.pop() || '';
    if (!table || (parts.length && parts.join('.') !== dataset)) throw new BadRequestException('Table hors du dataset de cette source.');
    const rows = await this.catalog(
      ctx,
      `SELECT column_name, data_type, is_nullable FROM \`${project}.${dataset}\`.INFORMATION_SCHEMA.COLUMNS
       WHERE table_name = @tbl ORDER BY ordinal_position`,
      { tbl: table }
    );
    // shortcut: clés primaires / étrangères (non contraintes dans BigQuery) non lues.
    return rows.map((row) => ({
      name: String(row.column_name),
      dataType: String(row.data_type),
      isNullable: row.is_nullable === 'YES',
      isPrimaryKey: false,
      isForeignKey: false
    }));
  }

  closeIdle(now = Date.now()) {
    for (const [key, entry] of this.clientCache) if (now - entry.lastUsed > POOL_IDLE_TTL_MS) this.clientCache.delete(key);
  }

  async closeAll() {
    this.clientCache.clear(); // client HTTP sans connexion persistante
  }

  private async catalog(ctx: ConnectorContext, sql: string, params?: Record<string, string>): Promise<Record<string, unknown>[]> {
    const [rows] = await (await this.client(ctx)).query({ ...this.query(ctx, sql, 30000), params });
    return rows as Record<string, unknown>[];
  }

  private query(ctx: ConnectorContext, sql: string, timeoutMs: number): Query {
    const { project, dataset, location } = this.target(ctx);
    const maxBytes = Number(ctx.connectionConfig?.maxBytesBilled) || DEFAULT_MAX_BYTES_BILLED;
    return {
      query: sql,
      useLegacySql: false,
      location,
      defaultDataset: { projectId: project, datasetId: dataset },
      maximumBytesBilled: String(Math.trunc(maxBytes)),
      jobTimeoutMs: Math.max(1, Math.trunc(timeoutMs))
    };
  }

  private target(ctx: ConnectorContext) {
    const cfg = ctx.connectionConfig || {};
    const project = String(cfg.projectId || '').trim();
    const dataset = String(cfg.dataset || cfg.schema || '').trim();
    const location = String(cfg.location || '').trim() || undefined;
    if (!/^[a-z0-9.:-]{6,63}$/.test(project)) throw new BadRequestException('BigQuery : identifiant de projet invalide.');
    if (!/^[A-Za-z0-9_]{1,1024}$/.test(dataset)) throw new BadRequestException('BigQuery : nom de dataset invalide.');
    if (location && !/^[A-Za-z0-9-]{2,30}$/.test(location)) throw new BadRequestException('BigQuery : localisation invalide.');
    return { project, dataset, location };
  }

  private async client(ctx: ConnectorContext): Promise<BigQuery> {
    const { project, location } = this.target(ctx);
    const raw = String(ctx.credentials?.serviceAccountKey || '').trim();
    let credentials: { type?: string; client_email?: string; private_key?: string };
    try {
      credentials = JSON.parse(raw);
    } catch {
      throw new BadRequestException('BigQuery : la clé du compte de service doit être le fichier JSON fourni par Google.');
    }
    if (credentials.type !== 'service_account' || !credentials.client_email || !credentials.private_key) {
      throw new BadRequestException('BigQuery : clé JSON de compte de service attendue (type « service_account »).');
    }
    const key = createHash('sha256').update(JSON.stringify([project, location || null, raw])).digest('hex');
    const cached = this.clientCache.get(key);
    if (cached) {
      cached.lastUsed = Date.now();
      return cached.client;
    }
    const { BigQuery } = await import('@google-cloud/bigquery'); // chargé au premier usage du moteur
    // Identifiants passés explicitement : jamais ceux de la machine (GOOGLE_APPLICATION_CREDENTIALS).
    const client = new BigQuery({ projectId: project, location, credentials: { client_email: credentials.client_email, private_key: credentials.private_key } });
    this.clientCache.set(key, { client, lastUsed: Date.now() });
    return client;
  }
}
