import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../common/database/database.service';
import { LlmRegistryService } from '../llm/llm-registry.service';
import { ApprovedQueryService } from './approved-query.service';
import { newId } from '../common/utils/id.utils';

const plainText = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const numbersOf = (value: string) => [...new Set(value.match(/\d+(?:[.,]\d+)?/g) ?? [])].sort().join('|');

/**
 * Deux questions proches par le sens peuvent différer par une année ou une valeur filtrée
 * (« en 2024 » / « en 2025 ») : le SQL n'est repris que si leurs nombres sont identiques
 * et si chaque texte filtré par le SQL figure dans la nouvelle question.
 */
export function cacheMatches(question: string, cachedQuestion: string, sql: string): boolean {
  if (numbersOf(question) !== numbersOf(cachedQuestion)) return false;
  const asked = plainText(question);
  const literals = [...sql.matchAll(/'((?:[^']|'')*)'/g)].map((match) => plainText(match[1].replace(/''/g, "'").replace(/%/g, '').trim()));
  return literals.every((literal) => !literal || /^\d/.test(literal) || asked.includes(literal));
}

@Injectable()
export class SemanticQueryCacheService {
  private readonly logger = new Logger('SemanticQueryCache');

  constructor(
    private readonly database: DatabaseService,
    private readonly llmRegistry: LlmRegistryService,
    private readonly approvedQueryService: ApprovedQueryService
  ) {}

  private cacheTableReady = false;

  private async ensureCacheTable() {
    if (this.cacheTableReady || !this.database.dbReady || !this.database.pool) return;
    await this.database.pool.query(`
      CREATE TABLE IF NOT EXISTS app_semantic_query_cache (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        datasource_id TEXT NOT NULL,
        question TEXT NOT NULL,
        sql TEXT NOT NULL,
        embedding vector,
        dense_model TEXT,
        hit_count INTEGER DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      -- Dimension libre : elle dépend du modèle d'embedding (1024 pour bge-m3, 3072 pour Gemini).
      ALTER TABLE app_semantic_query_cache ALTER COLUMN embedding TYPE vector;
      CREATE INDEX IF NOT EXISTS idx_semantic_query_cache_user_ds ON app_semantic_query_cache(user_id, datasource_id);
    `);
    this.cacheTableReady = true;
  }

  async findSimilarCachedQuery(userId: string, datasourceId: string, question: string, threshold = 0.92): Promise<string | null> {
    if (!this.database.dbReady || !this.database.pool) return null;
    try {
      await this.ensureCacheTable();
      const embedResult = await this.llmRegistry.embed([question]);
      if (!embedResult || !embedResult.vectors.length) return null;
      const vector = `[${embedResult.vectors[0].join(',')}]`;
      // Modèle d'embedding réellement utilisé : un vecteur d'un autre modèle n'est pas comparable.
      const currentModel = embedResult.modelId;

      const res = await this.database.pool.query(
        `SELECT question, sql, 1 - (embedding <=> $1::vector) AS similarity
         FROM app_semantic_query_cache
         WHERE user_id = $2 AND datasource_id = $3 AND dense_model = $4 AND embedding IS NOT NULL
         ORDER BY embedding <=> $1::vector ASC
         LIMIT 1`,
        [vector, userId, datasourceId, currentModel]
      );

      if (res.rowCount && res.rows[0].similarity >= threshold && cacheMatches(question, res.rows[0].question, res.rows[0].sql)) {
        const candidateSql = res.rows[0].sql;
        const isApproved = await this.approvedQueryService.isApproved(userId, datasourceId, candidateSql);
        if (!isApproved) {
          this.logger.warn(`[semantic-cache] Cached query is not approved for user, ignoring cache hit.`);
          return null;
        }

        await this.database.pool.query(
          `UPDATE app_semantic_query_cache SET hit_count = hit_count + 1 WHERE user_id = $1 AND datasource_id = $2 AND sql = $3`,
          [userId, datasourceId, candidateSql]
        ).catch(() => {});
        return candidateSql;
      }
    } catch (error) {
      this.logger.warn(`[semantic-cache] Error searching cache: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
    return null;
  }

  async cacheQuery(userId: string, datasourceId: string, question: string, sql: string): Promise<void> {
    if (!this.database.dbReady || !this.database.pool || !sql) return;
    try {
      await this.ensureCacheTable();
      const embedResult = await this.llmRegistry.embed([question]);
      if (!embedResult || !embedResult.vectors.length) return;
      const vector = `[${embedResult.vectors[0].join(',')}]`;
      // Modèle d'embedding réellement utilisé : un vecteur d'un autre modèle n'est pas comparable.
      const currentModel = embedResult.modelId;
      const id = newId('cache');

      await this.database.pool.query(
        `INSERT INTO app_semantic_query_cache (id, user_id, datasource_id, question, sql, embedding, dense_model)
         VALUES ($1, $2, $3, $4, $5, $6::vector, $7)
         ON CONFLICT DO NOTHING`,
        [id, userId, datasourceId, question, sql, vector, currentModel]
      );
    } catch (error) {
      this.logger.warn(`[semantic-cache] Error saving cache: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }
}
