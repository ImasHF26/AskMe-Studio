import { BadRequestException, Injectable, OnModuleDestroy } from '@nestjs/common';
import { allConnectors, getConnector } from '../connectors';
import { DialectError, type SqlConnector } from '../connectors/connector';
import { renderSql } from '../connectors/dialect/render';
import type { DatasourceResolvedContext } from '../datasources/datasource-manager.service';

export interface SqlExecutionRawResult {
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
  executionMs: number;
}

/**
 * Point unique d'exécution (optionCSV_XLSX.md §5) : l'AskMe-SQL validé est traduit pour le moteur de la source,
 * puis exécuté par son connecteur (lecture seule, délai). Les pools sont gérés par les connecteurs.
 */
@Injectable()
export class QueryExecutionService implements OnModuleDestroy {
  private readonly sweeper = setInterval(() => this.closeIdlePools(), 60_000);

  constructor() {
    this.sweeper.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.sweeper);
    await Promise.all(allConnectors().map((connector) => connector.closeAll()));
  }

  /** Ferme les pools inutilisés depuis 10 min (sources supprimées, mots de passe changés…). */
  closeIdlePools(now = Date.now()) {
    for (const connector of allConnectors()) connector.closeIdle(now);
  }

  /** La source peut-elle exécuter du Text-to-SQL ? */
  supports(type: string | undefined): boolean {
    return Boolean(getConnector(type));
  }

  async execute(context: DatasourceResolvedContext, askmeSql: string): Promise<SqlExecutionRawResult> {
    const startedAt = Date.now();
    const connector = this.connectorFor(context);
    const result = await connector.executeReadOnly(context, renderSql(askmeSql, connector.engine), {
      timeoutMs: Number(process.env.QUERY_TIMEOUT_MS || 30000)
    });
    return { ...result, executionMs: Date.now() - startedAt };
  }

  /**
   * Valide le SQL contre la base réelle sans renvoyer de lignes. `sqlError` distingue une erreur de la requête
   * (colonne inconnue, syntaxe, construction intraduisible) d'un problème de connexion, qui ne doit pas faire rejeter le SQL.
   */
  async dryRun(
    context: DatasourceResolvedContext,
    askmeSql: string
  ): Promise<{ ok: true } | { ok: false; error: string; sqlError: boolean }> {
    const connector = this.connectorFor(context);
    let nativeSql: string;
    try {
      nativeSql = renderSql(askmeSql, connector.engine);
    } catch (error) {
      if (error instanceof DialectError) return { ok: false, error: error.message, sqlError: true };
      throw error;
    }
    return connector.dryRun(context, nativeSql);
  }

  private connectorFor(context: DatasourceResolvedContext): SqlConnector {
    const connector = getConnector(context.type);
    if (!connector) throw new BadRequestException(`Les requêtes ne sont pas disponibles pour une source ${context.type}.`);
    return connector;
  }
}
