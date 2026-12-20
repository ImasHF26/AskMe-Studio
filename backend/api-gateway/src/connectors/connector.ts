/**
 * Contrat d'un connecteur SQL (optionCSV_XLSX.md §5).
 * Le SQL reçu par `dryRun` / `executeReadOnly` est déjà traduit dans le dialecte du moteur (dialect/render.ts).
 */

export type EngineId = 'postgresql' | 'mysql' | 'mariadb' | 'sqlserver' | 'oracle' | 'snowflake' | 'bigquery' | 'clickhouse';

export interface ConnectorContext {
  /** Hôte, port, base, schéma… déjà validés par la politique d'hôtes. */
  connectionConfig: Record<string, unknown>;
  /** Déchiffrés par DatasourceCryptoService. */
  credentials: Record<string, unknown>;
}

export type ResultRow = Record<string, string | number | null>;

export interface ExecuteResult {
  columns: string[];
  rows: ResultRow[];
}

export type DryRunResult = { ok: true } | { ok: false; error: string; sqlError: boolean };

export interface ProfiledTable {
  name: string;
  schema: string;
  tableName: string;
  type: 'table' | 'view';
}

export interface ProfiledColumn {
  name: string;
  dataType: string;
  isNullable: boolean;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  references?: { table: string; column: string };
}

export interface SqlConnector {
  readonly engine: EngineId;
  /** Teste la connexion et renvoie la version du serveur. */
  test(ctx: ConnectorContext): Promise<{ serverVersion: string; warnings: string[] }>;
  /** Équivalent d'EXPLAIN : vérifie la requête sans renvoyer de données. */
  dryRun(ctx: ConnectorContext, nativeSql: string): Promise<DryRunResult>;
  /** Exécution en lecture seule, avec délai ; lignes normalisées (nombres en number, dates en ISO). */
  executeReadOnly(ctx: ConnectorContext, nativeSql: string, opts: { timeoutMs: number }): Promise<ExecuteResult>;
  /**
   * Catalogue du moteur. Absent pour PostgreSQL, dont le profilage reste dans metadata-service.
   * shortcut: profilage des autres moteurs fait par la gateway (metadata-service n'a que pg) ; le déplacer si metadata-service partage les connecteurs.
   */
  listTables?(ctx: ConnectorContext): Promise<ProfiledTable[]>;
  getColumns?(ctx: ConnectorContext, qualifiedTable: string): Promise<ProfiledColumn[]>;
  closeIdle(now?: number): void;
  closeAll(): Promise<void>;
}

/** Ligne de résultat au format commun à tous les moteurs. */
export function normalizeResultRow(row: Record<string, unknown>): ResultRow {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => {
      if (value instanceof Date) return [key, value.toISOString()];
      if (typeof value === 'number' || typeof value === 'string') return [key, value];
      if (typeof value === 'bigint') return [key, Number.isSafeInteger(Number(value)) ? Number(value) : value.toString()];
      if (value === null || value === undefined) return [key, null];
      return [key, String(value)];
    })
  );
}

/** Requête que le traducteur de dialecte ne sait pas réécrire. */
export class DialectError extends Error {}

export const POOL_IDLE_TTL_MS = 10 * 60 * 1000;
