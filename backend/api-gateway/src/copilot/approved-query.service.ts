import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../common/database/database.service';

/**
 * Registre des requêtes SQL générées par le serveur.
 *
 * `/copilot/query/execute` reçoit le SQL du navigateur : sans ce registre, un client
 * pourrait exécuter n'importe quel SELECT qui passe la garde. Seul un SQL produit par
 * `generate` pour le même utilisateur et la même source (ou déjà enregistré dans un de
 * ses widgets) est accepté.
 */
@Injectable()
export class ApprovedQueryService {
  private readonly memory = new Set<string>();

  constructor(private readonly database: DatabaseService) {}

  async approve(userId: string, datasourceId: string, sql: string): Promise<void> {
    const hash = this.hash(sql);
    if (this.database.dbReady && this.database.pool) {
      await this.database.pool.query(
        `INSERT INTO app_approved_queries (user_id, datasource_id, sql_hash)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [userId, datasourceId, hash]
      );
      return;
    }
    this.memory.add(`${userId}|${datasourceId}|${hash}`);
  }

  async isApproved(userId: string, datasourceId: string, sql: string): Promise<boolean> {
    const hash = this.hash(sql);
    if (this.database.dbReady && this.database.pool) {
      const result = await this.database.pool.query(
        'SELECT 1 FROM app_approved_queries WHERE user_id = $1 AND datasource_id = $2 AND sql_hash = $3 LIMIT 1',
        [userId, datasourceId, hash]
      );
      return Boolean(result.rowCount);
    }
    return this.memory.has(`${userId}|${datasourceId}|${hash}`);
  }

  private hash(sql: string): string {
    return createHash('sha256').update(sql.trim()).digest('hex');
  }
}
