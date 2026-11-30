import { Injectable, Optional } from '@nestjs/common';
import { DatabaseService } from '../common/database/database.service';
import { newId } from '../common/utils/id.utils';

export interface AIMonitoringEventInput {
  traceId?: string;
  userId?: string;
  provider?: string;
  model?: string;
  eventType: 'copilot_interaction' | 'text_to_sql' | 'sql_execution' | 'narrative_generation' | 'feedback';
  status: 'success' | 'error' | 'validation_error' | 'rejected' | 'cannot_answer';
  responseTimeMs?: number;
  llmLatencyMs?: number;
  sqlExecutionTimeMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCost?: number;
  sqlStatus?: string;
  semanticContextStatus?: string;
  feedbackScore?: number; // 1 for positive, -1 for negative
  errorCategory?: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AIMonitoringService {
  constructor(private readonly database: DatabaseService) {}

  private getModelCostPerThousandTokens(provider: string, model: string): { inputPer1k: number; outputPer1k: number } {
    const p = (provider || '').toLowerCase();
    const m = (model || '').toLowerCase();
    if (p.includes('groq') || m.includes('llama') || m.includes('mixtral')) {
      // Groq pricing estimate (e.g. $0.05 / 1M input, $0.08 / 1M output -> $0.00005 / 1k)
      return { inputPer1k: 0.00005, outputPer1k: 0.00008 };
    }
    if (p.includes('openrouter') || m.includes('gpt-4') || m.includes('openai')) {
      return { inputPer1k: 0.005, outputPer1k: 0.015 };
    }
    // Local Ollama is free ($0)
    if (p.includes('ollama') || m.includes('qwen') || m.includes('deepseek')) {
      return { inputPer1k: 0, outputPer1k: 0 };
    }
    return { inputPer1k: 0.0001, outputPer1k: 0.0002 };
  }

  public calculateEstimatedCost(provider: string, model: string, inputTokens = 0, outputTokens = 0): number | undefined {
    if (!provider || provider.toLowerCase() === 'ollama') return 0;
    if (inputTokens <= 0 && outputTokens <= 0) return undefined;
    const rates = this.getModelCostPerThousandTokens(provider, model);
    const cost = (inputTokens / 1000) * rates.inputPer1k + (outputTokens / 1000) * rates.outputPer1k;
    return Number(cost.toFixed(6));
  }

  public async recordEvent(input: AIMonitoringEventInput): Promise<void> {
    if (!this.database.dbReady || !this.database.pool) return;

    try {
      const traceId = input.traceId || newId('trace');
      const userId = input.userId || 'system';
      const provider = input.provider || 'groq';
      const model = input.model || 'llama-3.1-8b-instant';
      const estimatedCost =
        input.estimatedCost !== undefined
          ? input.estimatedCost
          : this.calculateEstimatedCost(provider, model, input.inputTokens || 0, input.outputTokens || 0);

      await this.database.pool.query(
        `INSERT INTO ai_monitoring_events (
          id, trace_id, user_id, provider, model, event_type, status,
          response_time_ms, llm_latency_ms, sql_execution_time_ms,
          input_tokens, output_tokens, total_tokens, estimated_cost,
          sql_status, semantic_context_status, feedback_score, error_category, metadata
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
        [
          newId('evt'),
          traceId,
          userId,
          provider,
          model,
          input.eventType,
          input.status,
          input.responseTimeMs || 0,
          input.llmLatencyMs || 0,
          input.sqlExecutionTimeMs || 0,
          input.inputTokens || 0,
          input.outputTokens || 0,
          input.totalTokens || (input.inputTokens || 0) + (input.outputTokens || 0),
          estimatedCost !== undefined ? estimatedCost : null,
          input.sqlStatus || 'none',
          input.semanticContextStatus || 'ok',
          input.feedbackScore !== undefined ? input.feedbackScore : null,
          input.errorCategory || null,
          JSON.stringify(input.metadata || {})
        ]
      );
    } catch (error) {
      console.warn(`[ai-monitoring] Failed to record event: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  private getTimeFilterClause(period = '7d'): { clause: string; params: any[] } {
    const now = new Date();
    let cutoff = new Date();
    if (period === '24h') {
      cutoff.setHours(now.getHours() - 24);
    } else if (period === '30d') {
      cutoff.setDate(now.getDate() - 30);
    } else if (period === 'all') {
      return { clause: '1 = 1', params: [] };
    } else {
      // default 7d
      cutoff.setDate(now.getDate() - 7);
    }
    return { clause: 'created_at >= $1', params: [cutoff.toISOString()] };
  }

  public async getOverview(period = '7d') {
    if (!this.database.dbReady || !this.database.pool) {
      return {
        totalQuestions: 0,
        successRate: 0,
        averageResponseTimeMs: 0,
        p95ResponseTimeMs: 0,
        totalTokens: 0,
        usageNotReportedCount: 0,
        totalErrors: 0,
        estimatedCostUsd: 0,
        persistence: 'memory'
      };
    }

    const tf = this.getTimeFilterClause(period);
    const query = `
      SELECT
        COUNT(*) FILTER (WHERE event_type = 'text_to_sql') as total_questions,
        SUM(CASE WHEN status = 'success' AND event_type = 'sql_execution' THEN 1 ELSE 0 END) as success_count,
        COALESCE(AVG(response_time_ms), 0) as avg_response_time,
        COALESCE(SUM(total_tokens), 0) as total_tokens,
        COUNT(*) FILTER (
          WHERE event_type = 'text_to_sql'
            AND provider IN ('groq', 'openrouter', 'ollama')
            AND COALESCE(metadata->>'usageReported', 'false') != 'true'
        ) as usage_not_reported_count,
        SUM(CASE WHEN status IN ('error', 'validation_error', 'execution_error') THEN 1 ELSE 0 END) as total_errors,
        COALESCE(SUM(estimated_cost), 0) as total_cost
      FROM ai_monitoring_events
      WHERE ${tf.clause}
    `;

    const res = await this.database.pool.query(query, tf.params);
    const row = res.rows[0] || {};
    const totalQuestions = Number(row.total_questions || 0);
    const successCount = Number(row.success_count || 0);
    const successRate = totalQuestions > 0 ? Number(((successCount / totalQuestions) * 100).toFixed(1)) : 0;

    // P95 calculation
    const p95Query = `
      SELECT response_time_ms
      FROM ai_monitoring_events
      WHERE ${tf.clause}
      ORDER BY response_time_ms ASC
    `;
    const p95Res = await this.database.pool.query(p95Query, tf.params);
    const responseTimes = p95Res.rows.map((r) => Number(r.response_time_ms || 0));
    let p95ResponseTimeMs = 0;
    if (responseTimes.length > 0) {
      const idx = Math.floor(responseTimes.length * 0.95);
      p95ResponseTimeMs = responseTimes[Math.min(idx, responseTimes.length - 1)];
    }

    return {
      totalQuestions,
      successRate,
      averageResponseTimeMs: Math.round(Number(row.avg_response_time || 0)),
      p95ResponseTimeMs: Math.round(p95ResponseTimeMs),
      totalTokens: Number(row.total_tokens || 0),
      usageNotReportedCount: Number(row.usage_not_reported_count || 0),
      totalErrors: Number(row.total_errors || 0),
      estimatedCostUsd: Number(Number(row.total_cost || 0).toFixed(4)),
      persistence: 'postgresql'
    };
  }

  public async getLlmAnalytics(period = '7d') {
    if (!this.database.dbReady || !this.database.pool) return { providers: [], models: [], latency: [] };

    const tf = this.getTimeFilterClause(period);
    const providerQuery = `
      SELECT provider, COUNT(*) as count, SUM(total_tokens) as tokens, SUM(estimated_cost) as cost,
             AVG(llm_latency_ms) as avg_latency,
             COUNT(*) FILTER (WHERE COALESCE(metadata->>'usageReported', 'false') != 'true') as usage_not_reported_count
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND event_type = 'text_to_sql' AND provider IN ('groq', 'openrouter', 'ollama')
      GROUP BY provider
    `;
    const modelQuery = `
      SELECT model, provider, COUNT(*) as count, SUM(total_tokens) as tokens, SUM(estimated_cost) as cost,
             AVG(llm_latency_ms) as avg_latency,
             COUNT(*) FILTER (WHERE COALESCE(metadata->>'usageReported', 'false') != 'true') as usage_not_reported_count
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND event_type = 'text_to_sql' AND provider IN ('groq', 'openrouter', 'ollama')
      GROUP BY model, provider
    `;

    const [pRes, mRes] = await Promise.all([
      this.database.pool.query(providerQuery, tf.params),
      this.database.pool.query(modelQuery, tf.params)
    ]);

    return {
      providers: pRes.rows.map((r) => ({
        provider: r.provider,
        requests: Number(r.count),
        tokens: Number(r.tokens || 0),
        usageNotReportedRequests: Number(r.usage_not_reported_count || 0),
        costUsd: Number(Number(r.cost || 0).toFixed(4)),
        avgLatencyMs: Math.round(Number(r.avg_latency || 0))
      })),
      models: mRes.rows.map((r) => ({
        model: r.model,
        provider: r.provider,
        requests: Number(r.count),
        tokens: Number(r.tokens || 0),
        usageNotReportedRequests: Number(r.usage_not_reported_count || 0),
        costUsd: Number(Number(r.cost || 0).toFixed(4)),
        avgLatencyMs: Math.round(Number(r.avg_latency || 0))
      }))
    };
  }

  public async getQueryAnalytics(period = '7d') {
    if (!this.database.dbReady || !this.database.pool) {
      return { sqlGenerated: 0, sqlValidated: 0, sqlExecuted: 0, sqlErrors: 0, rejectedQueries: 0, emptyResults: 0 };
    }

    const tf = this.getTimeFilterClause(period);
    const query = `
      SELECT
        SUM(CASE WHEN event_type = 'text_to_sql' AND sql_status IS NOT NULL AND sql_status != 'none' THEN 1 ELSE 0 END) as sql_generated,
        SUM(CASE WHEN event_type = 'text_to_sql' AND sql_status = 'valid' THEN 1 ELSE 0 END) as sql_validated,
        SUM(CASE WHEN status = 'success' AND event_type = 'sql_execution' THEN 1 ELSE 0 END) as sql_executed,
        SUM(CASE WHEN event_type = 'sql_execution' AND status IN ('error', 'execution_error') THEN 1 ELSE 0 END) as sql_errors,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected_queries,
        SUM(CASE WHEN metadata->>'emptyResult' = 'true' THEN 1 ELSE 0 END) as empty_results
      FROM ai_monitoring_events
      WHERE ${tf.clause}
    `;

    const res = await this.database.pool.query(query, tf.params);
    const row = res.rows[0] || {};
    return {
      sqlGenerated: Number(row.sql_generated || 0),
      sqlValidated: Number(row.sql_validated || 0),
      sqlExecuted: Number(row.sql_executed || 0),
      sqlErrors: Number(row.sql_errors || 0),
      rejectedQueries: Number(row.rejected_queries || 0),
      emptyResults: Number(row.empty_results || 0)
    };
  }

  public async getFeedbackAnalytics(period = '7d') {
    if (!this.database.dbReady || !this.database.pool) return { positive: 0, negative: 0, satisfactionRate: 0 };

    const tf = this.getTimeFilterClause(period);
    const query = `
      SELECT
        SUM(CASE WHEN feedback_score = 1 THEN 1 ELSE 0 END) as positive,
        SUM(CASE WHEN feedback_score = -1 THEN 1 ELSE 0 END) as negative
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND feedback_score IS NOT NULL
    `;

    const res = await this.database.pool.query(query, tf.params);
    const row = res.rows[0] || {};
    const positive = Number(row.positive || 0);
    const negative = Number(row.negative || 0);
    const total = positive + negative;
    const satisfactionRate = total > 0 ? Number(((positive / total) * 100).toFixed(1)) : 0;

    return { positive, negative, satisfactionRate };
  }

  public async getHistory(period = '7d', limit = 50) {
    if (!this.database.dbReady || !this.database.pool) return [];

    const tf = this.getTimeFilterClause(period);
    const query = `
      SELECT id, trace_id, user_id, provider, model, event_type, status,
             response_time_ms, llm_latency_ms, sql_execution_time_ms,
             total_tokens, estimated_cost, sql_status, feedback_score, error_category, created_at, metadata
      FROM ai_monitoring_events
      WHERE ${tf.clause}
      ORDER BY created_at DESC
      LIMIT $2
    `;

    const res = await this.database.pool.query(query, [...tf.params, limit]);
    return res.rows.map((r) => ({
      id: r.id,
      traceId: r.trace_id,
      userId: r.user_id,
      provider: r.provider,
      model: r.model,
      eventType: r.event_type,
      status: r.status,
      responseTimeMs: Number(r.response_time_ms || 0),
      llmLatencyMs: Number(r.llm_latency_ms || 0),
      sqlExecutionTimeMs: Number(r.sql_execution_time_ms || 0),
      totalTokens: Number(r.total_tokens || 0),
      estimatedCostUsd: r.estimated_cost !== null ? Number(Number(r.estimated_cost).toFixed(4)) : null,
      sqlStatus: r.sql_status,
      feedbackScore: r.feedback_score !== null ? Number(r.feedback_score) : null,
      errorCategory: r.error_category,
      createdAt: r.created_at,
      metadata: r.metadata || {}
    }));
  }

  public async recordUserFeedback(traceId: string, score: number) {
    if (!this.database.dbReady || !this.database.pool) return;
    await this.database.pool.query(
      `UPDATE ai_monitoring_events SET feedback_score = $1 WHERE trace_id = $2 OR id = $2`,
      [score, traceId]
    );
  }
}
