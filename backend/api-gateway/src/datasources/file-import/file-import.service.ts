/**
 * Mode import (optionCSV_XLSX.md §9) : un fichier CSV / XLSX devient des tables PostgreSQL réelles,
 * dans la base dédiée `askme_files`, un schéma `f_<id>` et un compte lecteur `f_<id>_reader` par source.
 * La source se comporte ensuite comme une source PostgreSQL ordinaire (contexte construit côté serveur).
 */
import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { basename, extname } from 'node:path';
import { Pool, type PoolClient } from 'pg';
import type { AuthUser } from '../../auth/auth.service';
import { DatasourceCryptoService } from '../../common/crypto/datasource-crypto.service';
import { DatabaseService } from '../../common/database/database.service';
import { newId } from '../../common/utils/id.utils';
import { ColumnTypeTracker, convertCell, isEmptyCell, toSqlIdentifier } from './column-types';
import { ColumnProfiler, preferredMeasure, rowExclusion, TableAudit, trancheEdges, trancheLabel, type EdaColumn, type TableEda } from './eda';
import { detectImportFormat, openSheets, type ImportFormat } from './file-readers';

/** Types de source alimentés par import : jamais créés par `POST /datasources`. */
export const IMPORT_TYPES = new Set<string>(['csv', 'excel']);

export const IMPORT_LIMITS = { rows: 1_000_000, columns: 200, sheets: 20, cellChars: 10_000 };

export function fileUploadMaxBytes(): number {
  const mb = Number(process.env.FILE_UPLOAD_MAX_MB || 50);
  return (Number.isFinite(mb) && mb > 0 ? mb : 50) * 1024 * 1024;
}

export interface UploadedImportFile {
  path: string;
  originalname: string;
  size: number;
}

export interface ImportOptions {
  delimiter?: string;
  /** false : pas de ligne d'en-tête (colonnes colonne_1, colonne_2…). */
  header?: boolean;
}

/** Colonne importée, avec son rôle et son profil EDA (eda.ts). */
export type ImportedColumn = EdaColumn;

export interface ImportedTable {
  name: string;
  sourceName: string;
  /** Lignes de données chargées (totaux et lignes vides écartés). */
  rowCount: number;
  columns: ImportedColumn[];
  eda: TableEda;
}

export interface ImportReport {
  format: ImportFormat;
  fileName: string;
  encoding?: string;
  delimiter?: string;
  tables: ImportedTable[];
  warnings: string[];
}

const quoteIdent = (id: string) => `"${id.replace(/"/g, '""')}"`;
const schemaFor = (datasourceId: string) => `f_${datasourceId.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`;
const readerFor = (schema: string) => `${schema}_reader`;

function filesDbName(): string {
  const name = process.env.FILES_DB_NAME || 'askme_files';
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error('FILES_DB_NAME invalide.');
  return name;
}

function platformUrl(): URL {
  const raw = String(process.env.POSTGRES_URL || '');
  return new URL(raw.includes('://') ? raw : `postgresql://${raw}`);
}

@Injectable()
export class FileImportService {
  private readonly logger = new Logger('FileImportService');
  private filesPool?: Pool;
  private filesReady?: Promise<Pool>;

  constructor(
    private readonly database: DatabaseService,
    private readonly crypto: DatasourceCryptoService
  ) {}

  /**
   * Contexte d'exécution d'une source importée. Seul chemin qui peut viser le PostgreSQL interne :
   * hôte et base viennent du serveur, jamais de `connection_config`.
   */
  buildContext(connectionConfig: Record<string, unknown>, credentials: Record<string, unknown>) {
    const platform = platformUrl();
    return {
      type: 'postgresql' as const,
      connectionConfig: {
        host: platform.hostname,
        port: Number(platform.port || 5432),
        database: filesDbName(),
        schema: String(connectionConfig.schema || '')
      },
      credentials
    };
  }

  /** Dépose un fichier : crée la source, son schéma, son compte lecteur et ses tables. */
  async importNewFile(user: AuthUser, file: UploadedImportFile, options: ImportOptions, name?: string) {
    const pool = await this.files();
    const format = await detectImportFormat(file.path, file.originalname);
    const fileName = basename(file.originalname);
    const report = await this.analyze(file.path, format, fileName, options);

    const id = newId('ds');
    const schema = schemaFor(id);
    const reader = readerFor(schema);
    const password = randomBytes(24).toString('hex');

    await this.inTransaction(pool, async (client) => {
      // Mot de passe en hexadécimal : sûr dans un littéral (CREATE ROLE n'accepte pas de paramètre).
      await client.query(`CREATE ROLE ${quoteIdent(reader)} LOGIN NOINHERIT PASSWORD '${password}'`);
      await client.query(`CREATE SCHEMA ${quoteIdent(schema)}`);
      await this.load(client, schema, file.path, format, report, options);
      await this.grantReader(client, schema, reader);
    });

    const datasourceName = String(name || '').trim().slice(0, 120) || basename(fileName, extname(fileName));
    const createdAt = new Date().toISOString();
    try {
      await this.database.pool!.query(
        `INSERT INTO app_datasources (id, user_id, name, type, encrypted_credentials, connection_config, created_at)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
        [
          id,
          user.id,
          datasourceName,
          format,
          this.crypto.encryptJson({ username: reader, password }),
          JSON.stringify({ format, schema, fileName }),
          createdAt
        ]
      );
      await this.recordImport(id, user.id, file, format, schema, report, 'ok');
    } catch (error) {
      await this.dropFiles(id).catch(() => undefined);
      throw error;
    }

    return { datasource: { id, name: datasourceName, type: format, schema, createdAt }, report };
  }

  /** Nouvelle version du fichier : import dans un schéma temporaire, puis échange atomique. */
  async replaceFile(user: AuthUser, datasourceId: string, file: UploadedImportFile, options: ImportOptions) {
    const current = await this.database.pool!.query(
      'SELECT type FROM app_datasources WHERE id = $1 AND user_id = $2 LIMIT 1',
      [datasourceId, user.id]
    );
    if (!current.rowCount || !IMPORT_TYPES.has(current.rows[0].type)) {
      throw new BadRequestException("Cette source n'est pas une source de fichier importé.");
    }

    const pool = await this.files();
    const schema = schemaFor(datasourceId);
    const staging = `${schema}_new`;
    const fileName = basename(file.originalname);
    let format: ImportFormat = current.rows[0].type;
    let report: ImportReport | undefined;

    try {
      format = await detectImportFormat(file.path, file.originalname);
      report = await this.analyze(file.path, format, fileName, options);
      const previous = await this.lastReport(datasourceId);

      await this.inTransaction(pool, async (client) => {
        await client.query(`DROP SCHEMA IF EXISTS ${quoteIdent(staging)} CASCADE`);
        await client.query(`CREATE SCHEMA ${quoteIdent(staging)}`);
        await this.load(client, staging, file.path, format, report!, options);
        await client.query(`DROP SCHEMA IF EXISTS ${quoteIdent(schema)} CASCADE`);
        await client.query(`ALTER SCHEMA ${quoteIdent(staging)} RENAME TO ${quoteIdent(schema)}`);
        await this.grantReader(client, schema, readerFor(schema));
      });

      if (previous && structureKey(previous) !== structureKey(report)) {
        report.warnings.push('La structure du fichier a changé (tables ou colonnes) : vérifiez la couche sémantique de cette source.');
      }
      await this.database.pool!.query(
        `UPDATE app_datasources
         SET type = $1, connection_config = connection_config || $2::jsonb
         WHERE id = $3 AND user_id = $4`,
        [format, JSON.stringify({ format, fileName }), datasourceId, user.id]
      );
      await this.recordImport(datasourceId, user.id, file, format, schema, report, 'ok');
      return { datasourceId, report };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Erreur inconnue';
      await this.recordImport(datasourceId, user.id, file, format, schema, report, 'failed', message).catch(() => undefined);
      throw error;
    }
  }

  async listImports(userId: string, datasourceId: string) {
    this.requireDatabase();
    const result = await this.database.pool!.query(
      `SELECT i.id, i.original_name, i.format, i.size_bytes, i.status, i.error, i.report, i.created_at
       FROM app_file_imports i
       JOIN app_datasources d ON d.id = i.datasource_id
       WHERE i.datasource_id = $1 AND d.user_id = $2
       ORDER BY i.created_at DESC
       LIMIT 50`,
      [datasourceId, userId]
    );
    return result.rows.map((row) => ({
      id: row.id,
      originalName: row.original_name,
      format: row.format,
      sizeBytes: row.size_bytes === null ? null : Number(row.size_bytes),
      status: row.status,
      error: row.error,
      report: row.report,
      createdAt: new Date(row.created_at).toISOString()
    }));
  }

  /** Supprime le schéma et le compte lecteur d'une source importée. */
  async dropFiles(datasourceId: string): Promise<void> {
    const pool = await this.files();
    const schema = schemaFor(datasourceId);
    const reader = readerFor(schema);
    await pool.query(`DROP SCHEMA IF EXISTS ${quoteIdent(schema)} CASCADE`);
    await pool.query(`DROP SCHEMA IF EXISTS ${quoteIdent(`${schema}_new`)} CASCADE`);
    const role = await pool.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [reader]);
    if (role.rowCount) {
      await pool.query(`DROP OWNED BY ${quoteIdent(reader)}`); // retire le droit CONNECT sur askme_files
      await pool.query(`DROP ROLE ${quoteIdent(reader)}`);
    }
  }

  /** Première lecture : tables, colonnes, types, nombre de lignes et EDA, sans rien écrire. */
  async analyze(path: string, format: ImportFormat, fileName: string, options: ImportOptions): Promise<ImportReport> {
    const warnings: string[] = [];
    const baseName = basename(fileName, extname(fileName));
    const opened = await openSheets(path, format, baseName, { delimiter: options.delimiter }, warnings);
    const tables: ImportedTable[] = [];
    const takenTables = new Set<string>();
    let totalRows = 0;

    for await (const sheet of opened.sheets) {
      let header: unknown[] | undefined;
      const trackers: ColumnTypeTracker[] = [];
      const profilers: ColumnProfiler[] = [];
      let rowCount = 0;
      let width = 0;
      let ragged = 0;
      let totals = 0;

      for await (const cells of sheet.rows) {
        assertRowLimits(cells, sheet.name);
        if (options.header !== false && !header) {
          header = cells;
          continue;
        }
        const excluded = rowExclusion(cells);
        if (excluded) {
          if (excluded === 'total') totals += 1;
          continue;
        }
        // XLSX : les cellules vides en fin de ligne sont omises, ce n'est pas une anomalie.
        if (format === 'csv' && header && cells.length !== header.length) ragged += 1;
        width = Math.max(width, cells.length);
        cells.forEach((value, i) => {
          (trackers[i] ??= new ColumnTypeTracker()).observe(value);
          (profilers[i] ??= new ColumnProfiler()).observe(value);
        });
        rowCount += 1;
        totalRows += 1;
        if (totalRows > IMPORT_LIMITS.rows) {
          throw new BadRequestException(`Fichier trop long : plus de ${IMPORT_LIMITS.rows.toLocaleString('fr-FR')} lignes.`);
        }
      }

      if (!header && rowCount === 0) continue; // feuille vide
      if (tables.length >= IMPORT_LIMITS.sheets) {
        throw new BadRequestException(`Trop de feuilles : ${IMPORT_LIMITS.sheets} au maximum.`);
      }
      width = Math.max(width, header?.length ?? 0);
      const taken = new Set<string>();
      const samples: number[][] = [];
      const columns = Array.from({ length: width }, (_, i): ImportedColumn => {
        const fallback = `colonne_${i + 1}`;
        const originalName = header && !isEmptyCell(header[i]) ? String(convertCell(header[i], 'text')) : fallback;
        const name = toSqlIdentifier(originalName, taken, fallback);
        const type = trackers[i]?.type ?? 'text';
        const profiler = profilers[i] ?? new ColumnProfiler();
        profiler.empty += rowCount - profiler.empty - profiler.filled; // cellules absentes en fin de ligne
        const { role, profile, sorted } = profiler.finish(name, type);
        samples[i] = sorted;
        const example = trackers[i]?.example ?? null;
        const to = profile.variants?.find((v) => example !== null && v.from.includes(example))?.to;
        return { name, originalName, type, example: to ?? example, role, profile };
      });
      const eda: TableEda = { totalRowsExcluded: totals, derivedColumns: [] };
      this.addTrancheIfNoDimension(sheet.name, columns, samples, taken, eda, warnings);
      edaWarnings(sheet.name, columns, totals, warnings);
      if (ragged) {
        warnings.push(`« ${sheet.name} » : ${ragged} ligne(s) n'ont pas le même nombre de colonnes que l'en-tête ; elles sont complétées par des vides.`);
      }
      tables.push({
        name: toSqlIdentifier(sheet.name, takenTables, `table_${tables.length + 1}`),
        sourceName: sheet.name,
        rowCount,
        columns,
        eda
      });
    }

    if (!tables.length) throw new BadRequestException('Le fichier ne contient aucune donnée.');
    return { format, fileName, encoding: opened.encoding, delimiter: opened.delimiter, tables, warnings };
  }

  /**
   * Sans dimension, un fichier plat ne se découpe sur aucun axe : on en produit une,
   * les quartiles d'une mesure (« tranche_montant » : 1. ≤ q1 … 4. > q3).
   */
  private addTrancheIfNoDimension(
    sheetName: string,
    columns: ImportedColumn[],
    samples: number[][],
    taken: Set<string>,
    eda: TableEda,
    warnings: string[]
  ) {
    if (columns.some((c) => c.role === 'dimension')) return;
    const measure = preferredMeasure(columns);
    const sorted = measure ? samples[columns.indexOf(measure)] : undefined;
    const edges = sorted && trancheEdges(sorted);
    if (!measure || !edges) {
      warnings.push(`« ${sheetName} » : aucune dimension détectée ; les analyses par catégorie ne seront pas possibles sur cette table.`);
      return;
    }
    const name = toSqlIdentifier(`tranche_${measure.name}`, taken, `tranche_${columns.length + 1}`);
    columns.push({
      name,
      originalName: `Tranche de ${measure.originalName}`,
      type: 'text',
      example: trancheLabel(sorted[Math.floor(sorted.length / 2)], edges),
      role: 'dimension',
      profile: { empty: measure.profile.empty, missingMarkers: 0, distinct: edges.length + 1, distinctCapped: false },
      derivedFrom: { column: measure.name, kind: 'tranche', edges }
    });
    eda.derivedColumns.push(name);
    warnings.push(
      `« ${sheetName} » : aucune dimension détectée ; la dimension « ${name} » a été ajoutée (quartiles de « ${measure.originalName} » : ${edges.join(' ; ')}).`
    );
  }

  /** Seconde lecture : crée les tables et insère les lignes préparées par l'EDA, par lots paramétrés. */
  private async load(
    client: PoolClient,
    schema: string,
    path: string,
    format: ImportFormat,
    report: ImportReport,
    options: ImportOptions
  ): Promise<void> {
    const baseName = basename(report.fileName, extname(report.fileName));
    const opened = await openSheets(path, format, baseName, { delimiter: report.delimiter }, []);
    const bySource = new Map(report.tables.map((table) => [table.sourceName, table]));

    for await (const sheet of opened.sheets) {
      const table = bySource.get(sheet.name);
      if (!table) {
        for await (const _row of sheet.rows) void _row; // feuille vide, ignorée à l'analyse
        continue;
      }
      const target = `${quoteIdent(schema)}.${quoteIdent(table.name)}`;
      const columns = table.columns;
      await client.query(`CREATE TABLE ${target} (${columns.map((c) => `${quoteIdent(c.name)} ${c.type}`).join(', ')})`);

      // Limite PostgreSQL : 65 535 paramètres par requête.
      const batchSize = Math.max(1, Math.min(500, Math.floor(60_000 / columns.length)));
      const columnList = columns.map((c) => quoteIdent(c.name)).join(', ');
      let batch: unknown[][] = [];
      const flush = async () => {
        if (!batch.length) return;
        const params: unknown[] = [];
        const tuples = batch.map((row) => `(${row.map((value) => `$${params.push(value)}`).join(', ')})`);
        await client.query(`INSERT INTO ${target} (${columnList}) VALUES ${tuples.join(', ')}`, params);
        batch = [];
      };

      const audit = new TableAudit(table);
      let skipHeader = options.header !== false;
      for await (const cells of sheet.rows) {
        if (skipHeader) {
          skipHeader = false;
          continue;
        }
        if (rowExclusion(cells)) continue; // mêmes lignes écartées qu'à l'analyse
        const row = audit.prepare(cells);
        audit.observe(row);
        batch.push(row);
        if (batch.length >= batchSize) await flush();
      }
      await flush();
      report.warnings.push(...audit.finish());
    }
  }

  private async grantReader(client: PoolClient, schema: string, reader: string) {
    await client.query(`GRANT CONNECT ON DATABASE ${quoteIdent(filesDbName())} TO ${quoteIdent(reader)}`);
    await client.query(`GRANT USAGE ON SCHEMA ${quoteIdent(schema)} TO ${quoteIdent(reader)}`);
    await client.query(`GRANT SELECT ON ALL TABLES IN SCHEMA ${quoteIdent(schema)} TO ${quoteIdent(reader)}`);
  }

  private async lastReport(datasourceId: string): Promise<ImportReport | undefined> {
    const result = await this.database.pool!.query(
      `SELECT report FROM app_file_imports WHERE datasource_id = $1 AND status = 'ok' ORDER BY created_at DESC LIMIT 1`,
      [datasourceId]
    );
    return result.rows[0]?.report;
  }

  private async recordImport(
    datasourceId: string,
    userId: string,
    file: UploadedImportFile,
    format: ImportFormat,
    schema: string,
    report: ImportReport | undefined,
    status: 'ok' | 'failed',
    error?: string
  ) {
    await this.database.pool!.query(
      `INSERT INTO app_file_imports (id, datasource_id, user_id, original_name, format, size_bytes, sha256, schema_name, report, status, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)`,
      [
        newId('imp'),
        datasourceId,
        userId,
        basename(file.originalname),
        format,
        file.size,
        await sha256(file.path).catch(() => null),
        schema,
        JSON.stringify(report || {}),
        status,
        error || null
      ]
    );
  }

  private requireDatabase() {
    if (!this.database.dbReady || !this.database.pool) {
      throw new ServiceUnavailableException("L'import de fichiers nécessite la base PostgreSQL de la plateforme.");
    }
  }

  /** Pool vers `askme_files`, créée au premier usage (les scripts initdb ne tournent qu'à la création du volume). */
  private async files(): Promise<Pool> {
    this.requireDatabase();
    this.filesReady ??= this.initFilesDatabase().catch((error) => {
      this.filesReady = undefined;
      throw error;
    });
    return this.filesReady;
  }

  private async initFilesDatabase(): Promise<Pool> {
    const name = filesDbName();
    const exists = await this.database.pool!.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!exists.rowCount) {
      await this.database.pool!.query(`CREATE DATABASE ${quoteIdent(name)}`).catch((error) => {
        if (error?.code !== '42P04') throw error; // créée entre-temps par un autre appel
      });
      this.logger.log(`Base ${name} créée pour les fichiers importés.`);
    }
    const url = platformUrl();
    url.pathname = `/${name}`;
    const pool = new Pool({ connectionString: url.toString(), max: 5 });
    pool.on('error', () => undefined);
    // Personne ne se connecte à askme_files ni n'écrit dans public, sauf droits accordés source par source.
    await pool.query(`REVOKE ALL ON DATABASE ${quoteIdent(name)} FROM PUBLIC`);
    await pool.query('REVOKE ALL ON SCHEMA public FROM PUBLIC');
    this.filesPool = pool;
    return pool;
  }

  private async inTransaction(pool: Pool, work: (client: PoolClient) => Promise<void>) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await work(client);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

function assertRowLimits(cells: unknown[], sheetName: string) {
  if (cells.length > IMPORT_LIMITS.columns) {
    throw new BadRequestException(`« ${sheetName} » : plus de ${IMPORT_LIMITS.columns} colonnes.`);
  }
  for (const cell of cells) {
    if (typeof cell === 'string' && cell.length > IMPORT_LIMITS.cellChars) {
      throw new BadRequestException(`« ${sheetName} » : une cellule dépasse ${IMPORT_LIMITS.cellChars} caractères.`);
    }
  }
}

/** Avertissements de l'analyse : totaux écartés, valeurs manquantes, libellés harmonisés. */
function edaWarnings(sheetName: string, columns: ImportedColumn[], totals: number, warnings: string[]) {
  if (totals) {
    warnings.push(`« ${sheetName} » : ${totals} ligne(s) de total ou de sous-total écartée(s) : elles compteraient deux fois dans les sommes.`);
  }
  const markers = columns.filter((c) => c.profile.missingMarkers);
  if (markers.length) {
    const detail = markers.map((c) => `« ${c.originalName} » (${c.profile.missingMarkers})`).join(', ');
    warnings.push(`« ${sheetName} » : valeurs notées « N/A », « - »… lues comme vides dans ${detail}.`);
  }
  for (const column of columns) {
    if (!column.profile.variants) continue;
    const shown = column.profile.variants.slice(0, 3).map((v) => `${v.from.map((f) => `« ${f} »`).join(', ')} → « ${v.to} »`);
    const more = column.profile.variants.length > 3 ? ` et ${column.profile.variants.length - 3} autre(s)` : '';
    warnings.push(`« ${sheetName} » : libellés harmonisés dans « ${column.originalName} » : ${shown.join(' ; ')}${more}.`);
  }
}

function structureKey(report: ImportReport): string {
  return JSON.stringify(report.tables.map((t) => [t.name, t.columns.map((c) => [c.name, c.type])]));
}

function sha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}
