import { Injectable, Optional } from '@nestjs/common';
import { LlmRegistryService } from '../llm/llm-registry.service';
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
  sessionId?: string; // For per-session cost tracking
}

interface StoredAIMonitoringEvent {
  id: string;
  traceId: string;
  userId: string;
  provider: string;
  model: string;
  eventType: AIMonitoringEventInput['eventType'];
  status: AIMonitoringEventInput['status'];
  responseTimeMs: number;
  llmLatencyMs: number;
  sqlExecutionTimeMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCost: number | null;
  sqlStatus: string;
  semanticContextStatus: string;
  feedbackScore: number | null;
  errorCategory: string | null;
  sessionId: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

@Injectable()
export class AIMonitoringService {
  private readonly memoryEvents: StoredAIMonitoringEvent[] = [];

  constructor(
    private readonly database: DatabaseService,
    @Optional() private readonly llmRegistry?: LlmRegistryService
  ) {}

  /**
   * Tarifs en $ par million de tokens, par nom de modèle exact (vérifiez les pages tarifaires officielles).
   * Surcharge possible sans redéploiement : LLM_PRICING_JSON='{"modele":{"input":0.1,"output":0.5}}'.
   */
  private static readonly DEFAULT_PRICING_PER_MILLION: Record<string, { input: number; output: number }> = {
    'gpt-4o-mini': { input: 0.15, output: 0.6 },
    'openai/gpt-4o-mini': { input: 0.15, output: 0.6 },
    'llama-3.1-8b-instant': { input: 0.05, output: 0.08 }
  };

  private getModelCostPerThousandTokens(provider: string, model: string): { inputPer1k: number; outputPer1k: number } {
    // Prix saisis dans Admin → Modèles IA en priorité
    const registered = this.llmRegistry?.priceFor(provider, model);
    if (registered) return registered;
    const p = (provider || '').toLowerCase();
    const m = (model || '').toLowerCase();
    let overrides: Record<string, { input: number; output: number }> = {};
    try {
      overrides = JSON.parse(process.env.LLM_PRICING_JSON || '{}');
    } catch {
      overrides = {};
    }
    const price = overrides[m] || AIMonitoringService.DEFAULT_PRICING_PER_MILLION[m];
    if (price) return { inputPer1k: price.input / 1000, outputPer1k: price.output / 1000 };
    if (p.includes('ollama')) return { inputPer1k: 0, outputPer1k: 0 };
    if (p.includes('groq')) return { inputPer1k: 0.00005, outputPer1k: 0.00008 }; // estimation : petits modèles Groq
    return { inputPer1k: 0.0001, outputPer1k: 0.0002 }; // estimation générique : renseigner LLM_PRICING_JSON
  }

  public calculateEstimatedCost(provider: string, model: string, inputTokens = 0, outputTokens = 0): number | undefined {
    if (!provider || provider.toLowerCase() === 'ollama') return 0;
    if (inputTokens <= 0 && outputTokens <= 0) return undefined;
    const rates = this.getModelCostPerThousandTokens(provider, model);
    const cost = (inputTokens / 1000) * rates.inputPer1k + (outputTokens / 1000) * rates.outputPer1k;
    return Number(cost.toFixed(6));
  }

  public async recordEvent(input: AIMonitoringEventInput): Promise<void> {
    try {
      const traceId = input.traceId || newId('trace');
      const userId = input.userId || 'system';
      const provider = input.provider || 'groq';
      const model = input.model || 'llama-3.1-8b-instant';
      const estimatedCost =
        input.estimatedCost !== undefined
          ? input.estimatedCost
          : this.calculateEstimatedCost(provider, model, input.inputTokens || 0, input.outputTokens || 0);

      const event: StoredAIMonitoringEvent = {
        id: newId('evt'),
        traceId,
        userId,
        provider,
        model,
        eventType: input.eventType,
        status: input.status,
        responseTimeMs: input.responseTimeMs || 0,
        llmLatencyMs: input.llmLatencyMs || 0,
        sqlExecutionTimeMs: input.sqlExecutionTimeMs || 0,
        inputTokens: input.inputTokens || 0,
        outputTokens: input.outputTokens || 0,
        totalTokens: input.totalTokens || (input.inputTokens || 0) + (input.outputTokens || 0),
        estimatedCost: estimatedCost !== undefined ? estimatedCost : null,
        sqlStatus: input.sqlStatus || 'none',
        semanticContextStatus: input.semanticContextStatus || 'ok',
        feedbackScore: input.feedbackScore !== undefined ? input.feedbackScore : null,
        errorCategory: input.errorCategory || null,
        sessionId: input.sessionId || null,
        metadata: input.metadata || {},
        createdAt: new Date()
      };

      if (!this.database.dbReady || !this.database.pool) {
        this.memoryEvents.push(event);
        if (this.memoryEvents.length > 5000) this.memoryEvents.shift();
        return;
      }

      await this.database.pool.query(
        `INSERT INTO ai_monitoring_events (
          id, trace_id, user_id, provider, model, event_type, status,
          response_time_ms, llm_latency_ms, sql_execution_time_ms,
          input_tokens, output_tokens, total_tokens, estimated_cost,
          sql_status, semantic_context_status, feedback_score, error_category, session_id, metadata
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
        [
          event.id,
          event.traceId,
          event.userId,
          event.provider,
          event.model,
          event.eventType,
          event.status,
          event.responseTimeMs,
          event.llmLatencyMs,
          event.sqlExecutionTimeMs,
          event.inputTokens,
          event.outputTokens,
          event.totalTokens,
          event.estimatedCost,
          event.sqlStatus,
          event.semanticContextStatus,
          event.feedbackScore,
          event.errorCategory,
          event.sessionId,
          JSON.stringify(event.metadata)
        ]
      );
    } catch (error) {
      console.warn(`[ai-monitoring] Failed to record event: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }

  private getMemoryEvents(period: string): StoredAIMonitoringEvent[] {
    if (period === 'all') return this.memoryEvents;

    const cutoff = new Date();
    if (period === '24h') {
      cutoff.setHours(cutoff.getHours() - 24);
    } else if (period === '30d') {
      cutoff.setDate(cutoff.getDate() - 30);
    } else {
      cutoff.setDate(cutoff.getDate() - 7);
    }

    return this.memoryEvents.filter((event) => event.createdAt >= cutoff);
  }

  private getMemoryPerformanceMetrics(period: string) {
    const events = this.getMemoryEvents(period);
    const responseTimes = events.map((event) => event.responseTimeMs).filter((time) => time > 0).sort((a, b) => a - b);
    const percentile = (p: number) =>
      responseTimes.length > 0 ? responseTimes[Math.min(Math.floor(responseTimes.length * p), responseTimes.length - 1)] : 0;
    const sqlEvents = events.filter((event) => event.eventType === 'text_to_sql');
    const average = (select: (event: StoredAIMonitoringEvent) => number) =>
      sqlEvents.length > 0 ? Math.round(sqlEvents.reduce((sum, event) => sum + select(event), 0) / sqlEvents.length) : 0;
    const modelGroups = new Map<string, StoredAIMonitoringEvent[]>();

    for (const event of sqlEvents) {
      const key = `${event.provider}\u0000${event.model}`;
      modelGroups.set(key, [...(modelGroups.get(key) || []), event]);
    }

    return {
      averageLatencyMs: average((event) => event.responseTimeMs),
      p50LatencyMs: percentile(0.5),
      p95LatencyMs: percentile(0.95),
      p99LatencyMs: percentile(0.99),
      averageLlmLatencyMs: average((event) => event.llmLatencyMs),
      averageSqlExecutionTimeMs: average((event) => event.sqlExecutionTimeMs),
      modelPerformance: Array.from(modelGroups.values())
        .map((group) => ({
          model: group[0].model,
          provider: group[0].provider,
          requestCount: group.length,
          avgResponseMs: Math.round(group.reduce((sum, event) => sum + event.responseTimeMs, 0) / group.length),
          avgLlmLatencyMs: Math.round(group.reduce((sum, event) => sum + event.llmLatencyMs, 0) / group.length),
          avgSqlExecutionMs: Math.round(group.reduce((sum, event) => sum + event.sqlExecutionTimeMs, 0) / group.length)
        }))
        .sort((a, b) => b.requestCount - a.requestCount),
      persistence: 'memory'
    };
  }

  private getMemoryCostMetrics(period: string) {
    const events = this.getMemoryEvents(period).filter(
      (event) => event.eventType === 'text_to_sql' && event.provider !== 'ollama'
    );
    const totalInputTokens = events.reduce((sum, event) => sum + event.inputTokens, 0);
    const totalOutputTokens = events.reduce((sum, event) => sum + event.outputTokens, 0);
    const totalTokens = events.reduce((sum, event) => sum + event.totalTokens, 0);
    const totalCost = events.reduce((sum, event) => sum + (event.estimatedCost || 0), 0);
    const groupBy = <T>(keyFor: (event: StoredAIMonitoringEvent) => string, mapGroup: (key: string, group: StoredAIMonitoringEvent[]) => T) => {
      const groups = new Map<string, StoredAIMonitoringEvent[]>();
      for (const event of events) {
        const key = keyFor(event);
        groups.set(key, [...(groups.get(key) || []), event]);
      }
      return Array.from(groups, ([key, group]) => mapGroup(key, group));
    };

    const costPerUser = groupBy(
      (event) => event.userId,
      (userId, group) => ({
        userId,
        costUsd: Number(group.reduce((sum, event) => sum + (event.estimatedCost || 0), 0).toFixed(4)),
        inputTokens: group.reduce((sum, event) => sum + event.inputTokens, 0),
        outputTokens: group.reduce((sum, event) => sum + event.outputTokens, 0),
        requestCount: group.length
      })
    ).sort((a, b) => b.costUsd - a.costUsd);
    const costPerModel = groupBy(
      (event) => `${event.provider}\u0000${event.model}`,
      (_, group) => ({
        provider: group[0].provider,
        model: group[0].model,
        costUsd: Number(group.reduce((sum, event) => sum + (event.estimatedCost || 0), 0).toFixed(4)),
        inputTokens: group.reduce((sum, event) => sum + event.inputTokens, 0),
        outputTokens: group.reduce((sum, event) => sum + event.outputTokens, 0),
        requestCount: group.length
      })
    ).sort((a, b) => b.costUsd - a.costUsd);
    const costPerSession = groupBy(
      (event) => (event.sessionId ? `${event.sessionId}\u0000${event.userId}` : ''),
      (key, group) => {
        const [sessionId, userId] = key.split('\u0000');
        const start = Math.min(...group.map((event) => event.createdAt.getTime()));
        const end = Math.max(...group.map((event) => event.createdAt.getTime()));
        return {
          sessionId,
          userId,
          costUsd: Number(group.reduce((sum, event) => sum + (event.estimatedCost || 0), 0).toFixed(4)),
          totalTokens: group.reduce((sum, event) => sum + event.totalTokens, 0),
          requestCount: group.length,
          sessionStart: new Date(start).toISOString(),
          sessionEnd: new Date(end).toISOString(),
          durationMinutes: Math.round((end - start) / 60000)
        };
      }
    )
      .filter((session) => session.sessionId)
      .sort((a, b) => b.costUsd - a.costUsd);

    return {
      totalCostUsd: Number(totalCost.toFixed(4)),
      costPerRequest: events.length > 0 ? Number((totalCost / events.length).toFixed(6)) : 0,
      costPerUser,
      costPerModel,
      costPerSession,
      tokenMetrics: {
        totalInputTokens,
        totalOutputTokens,
        totalTokens,
        avgInputTokensPerRequest: events.length > 0 ? Math.round(totalInputTokens / events.length) : 0,
        avgOutputTokensPerRequest: events.length > 0 ? Math.round(totalOutputTokens / events.length) : 0
      },
      persistence: 'memory'
    };
  }

  private getMemoryOverview(period: string) {
    const events = this.getMemoryEvents(period);
    const questions = events.filter((event) => event.eventType === 'text_to_sql');
    const executions = events.filter((event) => event.eventType === 'sql_execution');
    const successfulExecutions = executions.filter((event) => event.status === 'success').length;
    const responseTimes = events.map((event) => event.responseTimeMs).sort((a, b) => a - b);
    const totalTokens = events.reduce((sum, event) => sum + event.totalTokens, 0);
    const totalCost = events.reduce((sum, event) => sum + (event.estimatedCost || 0), 0);
    return {
      totalQuestions: questions.length,
      successRate: executions.length > 0 ? Number(((successfulExecutions / executions.length) * 100).toFixed(1)) : 0,
      averageResponseTimeMs: events.length > 0 ? Math.round(events.reduce((sum, event) => sum + event.responseTimeMs, 0) / events.length) : 0,
      p95ResponseTimeMs:
        responseTimes.length > 0 ? responseTimes[Math.min(Math.floor(responseTimes.length * 0.95), responseTimes.length - 1)] : 0,
      totalTokens,
      usageNotReportedCount: questions.filter(
        (event) =>
          ['groq', 'openrouter', 'ollama'].includes(event.provider) && event.metadata.usageReported !== true
      ).length,
      totalErrors: events.filter((event) =>
        ['error', 'validation_error', 'execution_error'].includes(event.status)
      ).length,
      estimatedCostUsd: Number(totalCost.toFixed(4)),
      persistence: 'memory'
    };
  }

  private getMemoryLlmAnalytics(period: string) {
    const events = this.getMemoryEvents(period).filter(
      (event) =>
        event.eventType === 'text_to_sql' && ['groq', 'openrouter', 'ollama'].includes(event.provider)
    );
    const groupBy = (keyFor: (event: StoredAIMonitoringEvent) => string) => {
      const groups = new Map<string, StoredAIMonitoringEvent[]>();
      for (const event of events) {
        const key = keyFor(event);
        groups.set(key, [...(groups.get(key) || []), event]);
      }
      return groups;
    };
    const summarize = (group: StoredAIMonitoringEvent[]) => ({
      requests: group.length,
      tokens: group.reduce((sum, event) => sum + event.totalTokens, 0),
      usageNotReportedRequests: group.filter((event) => event.metadata.usageReported !== true).length,
      costUsd: Number(group.reduce((sum, event) => sum + (event.estimatedCost || 0), 0).toFixed(4)),
      avgLatencyMs: Math.round(group.reduce((sum, event) => sum + event.llmLatencyMs, 0) / group.length)
    });

    return {
      providers: Array.from(groupBy((event) => event.provider), ([provider, group]) => ({
        provider,
        ...summarize(group)
      })),
      models: Array.from(groupBy((event) => `${event.provider}\u0000${event.model}`), ([key, group]) => {
        const [provider, model] = key.split('\u0000');
        return { provider, model, ...summarize(group) };
      })
    };
  }

  private getMemoryQueryAnalytics(period: string) {
    const events = this.getMemoryEvents(period);
    return {
      sqlGenerated: events.filter((event) => event.eventType === 'text_to_sql' && event.sqlStatus !== 'none').length,
      sqlValidated: events.filter((event) => event.eventType === 'text_to_sql' && event.sqlStatus === 'valid').length,
      sqlExecuted: events.filter((event) => event.eventType === 'sql_execution' && event.status === 'success').length,
      sqlErrors: events.filter(
        (event) => event.eventType === 'sql_execution' && ['error', 'execution_error'].includes(event.status)
      ).length,
      rejectedQueries: events.filter((event) => event.status === 'rejected').length,
      emptyResults: events.filter(
        (event) => event.metadata.emptyResult === true || event.metadata.emptyResult === 'true'
      ).length
    };
  }

  private getMemoryFeedbackAnalytics(period: string) {
    const feedbackEvents = this.getMemoryEvents(period).filter((event) => event.feedbackScore !== null);
    const positive = feedbackEvents.filter((event) => event.feedbackScore === 1).length;
    const negative = feedbackEvents.filter((event) => event.feedbackScore === -1).length;
    const total = positive + negative;
    return { positive, negative, total, satisfactionRate: total > 0 ? Number(((positive / total) * 100).toFixed(1)) : 0 };
  }

  private getMemoryHistory(period: string, limit: number) {
    return this.getMemoryEvents(period)
      .slice()
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((event) => ({
        id: event.id,
        traceId: event.traceId,
        userId: event.userId,
        provider: event.provider,
        model: event.model,
        eventType: event.eventType,
        status: event.status,
        responseTimeMs: event.responseTimeMs,
        llmLatencyMs: event.llmLatencyMs,
        sqlExecutionTimeMs: event.sqlExecutionTimeMs,
        totalTokens: event.totalTokens,
        estimatedCostUsd: event.estimatedCost !== null ? Number(event.estimatedCost.toFixed(4)) : null,
        sqlStatus: event.sqlStatus,
        feedbackScore: event.feedbackScore,
        errorCategory: event.errorCategory,
        createdAt: event.createdAt,
        metadata: event.metadata
      }));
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

  private async computePercentiles(period: string): Promise<{p50: number; p95: number; p99: number}> {
    if (!this.database.dbReady || !this.database.pool) return { p50: 0, p95: 0, p99: 0 };

    const tf = this.getTimeFilterClause(period);
    const query = `
      SELECT response_time_ms, llm_latency_ms, sql_execution_time_ms
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND response_time_ms > 0
      ORDER BY response_time_ms ASC
    `;
    const res = await this.database.pool.query(query, tf.params);
    const responseTimes = res.rows.map((r) => Number(r.response_time_ms || 0));

    const percentile = (arr: number[], p: number): number => {
      if (arr.length === 0) return 0;
      const idx = Math.floor(arr.length * p);
      return arr[Math.min(idx, arr.length - 1)];
    };

    return {
      p50: percentile(responseTimes, 0.5),
      p95: percentile(responseTimes, 0.95),
      p99: percentile(responseTimes, 0.99)
    };
  }

  public async getPerformanceMetrics(period = '7d') {
    if (!this.database.dbReady || !this.database.pool) {
      return this.getMemoryPerformanceMetrics(period);
    }

    const tf = this.getTimeFilterClause(period);
    const percentiles = await this.computePercentiles(period);

    // Model-specific performance
    const modelQuery = `
      SELECT model, provider,
             COUNT(*) as request_count,
             AVG(response_time_ms) as avg_response_ms,
             AVG(llm_latency_ms) as avg_llm_ms,
             AVG(sql_execution_time_ms) as avg_sql_ms
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND event_type = 'text_to_sql'
      GROUP BY model, provider
      ORDER BY request_count DESC
    `;
    const modelRes = await this.database.pool.query(modelQuery, tf.params);
    const modelPerformance = modelRes.rows.map((r) => ({
      model: r.model,
      provider: r.provider,
      requestCount: Number(r.request_count),
      avgResponseMs: Math.round(Number(r.avg_response_ms || 0)),
      avgLlmLatencyMs: Math.round(Number(r.avg_llm_ms || 0)),
      avgSqlExecutionMs: Math.round(Number(r.avg_sql_ms || 0))
    }));

    // Overall averages
    const avgQuery = `
      SELECT AVG(response_time_ms) as avg_response,
             AVG(llm_latency_ms) as avg_llm,
             AVG(sql_execution_time_ms) as avg_sql
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND event_type = 'text_to_sql'
    `;
    const avgRes = await this.database.pool.query(avgQuery, tf.params);
    const avgRow = avgRes.rows[0] || {};

    return {
      averageLatencyMs: Math.round(Number(avgRow.avg_response || 0)),
      p50LatencyMs: Math.round(percentiles.p50),
      p95LatencyMs: Math.round(percentiles.p95),
      p99LatencyMs: Math.round(percentiles.p99),
      averageLlmLatencyMs: Math.round(Number(avgRow.avg_llm || 0)),
      averageSqlExecutionTimeMs: Math.round(Number(avgRow.avg_sql || 0)),
      modelPerformance,
      persistence: 'postgresql'
    };
  }

  public async getCostMetrics(period = '7d') {
    if (!this.database.dbReady || !this.database.pool) {
      return this.getMemoryCostMetrics(period);
    }

    const tf = this.getTimeFilterClause(period);

    // Total tokens & cost
    const totalQuery = `
      SELECT SUM(input_tokens) as total_input,
             SUM(output_tokens) as total_output,
             SUM(total_tokens) as total_tokens,
             SUM(estimated_cost) as total_cost,
             COUNT(*) as request_count
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND event_type = 'text_to_sql' AND provider != 'ollama'
    `;
    const totalRes = await this.database.pool.query(totalQuery, tf.params);
    const totalRow = totalRes.rows[0] || {};
    const totalInput = Number(totalRow.total_input || 0);
    const totalOutput = Number(totalRow.total_output || 0);
    const totalTokens = Number(totalRow.total_tokens || 0);
    const totalCost = Number(totalRow.total_cost || 0);
    const requestCount = Number(totalRow.request_count || 0);

    // Cost per user
    const userCostQuery = `
      SELECT user_id,
             SUM(estimated_cost) as user_cost,
             SUM(input_tokens) as user_input_tokens,
             SUM(output_tokens) as user_output_tokens,
             COUNT(*) as user_request_count
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND event_type = 'text_to_sql' AND provider != 'ollama'
      GROUP BY user_id
      ORDER BY user_cost DESC
    `;
    const userRes = await this.database.pool.query(userCostQuery, tf.params);

    // Cost per model
    const modelCostQuery = `
      SELECT provider, model,
             SUM(estimated_cost) as model_cost,
             SUM(input_tokens) as model_input_tokens,
             SUM(output_tokens) as model_output_tokens,
             COUNT(*) as model_request_count
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND event_type = 'text_to_sql' AND provider != 'ollama'
      GROUP BY provider, model
      ORDER BY model_cost DESC
    `;
    const modelRes = await this.database.pool.query(modelCostQuery, tf.params);

    // Cost per session
    const sessionCostQuery = `
      SELECT session_id, user_id,
             SUM(estimated_cost) as session_cost,
             SUM(total_tokens) as session_tokens,
             COUNT(*) as session_request_count,
             MIN(created_at) as session_start,
             MAX(created_at) as session_end
      FROM ai_monitoring_events
      WHERE ${tf.clause} AND event_type = 'text_to_sql' AND session_id IS NOT NULL AND provider != 'ollama'
      GROUP BY session_id, user_id
      ORDER BY session_cost DESC
    `;
    const sessionRes = await this.database.pool.query(sessionCostQuery, tf.params);

    return {
      totalCostUsd: Number(totalCost.toFixed(4)),
      costPerRequest: requestCount > 0 ? Number((totalCost / requestCount).toFixed(6)) : 0,
      costPerUser: userRes.rows.map((r) => ({
        userId: r.user_id,
        costUsd: Number(Number(r.user_cost || 0).toFixed(4)),
        inputTokens: Number(r.user_input_tokens || 0),
        outputTokens: Number(r.user_output_tokens || 0),
        requestCount: Number(r.user_request_count)
      })),
      costPerModel: modelRes.rows.map((r) => ({
        provider: r.provider,
        model: r.model,
        costUsd: Number(Number(r.model_cost || 0).toFixed(4)),
        inputTokens: Number(r.model_input_tokens || 0),
        outputTokens: Number(r.model_output_tokens || 0),
        requestCount: Number(r.model_request_count)
      })),
      costPerSession: sessionRes.rows.map((r) => ({
        sessionId: r.session_id,
        userId: r.user_id,
        costUsd: Number(Number(r.session_cost || 0).toFixed(4)),
        totalTokens: Number(r.session_tokens || 0),
        requestCount: Number(r.session_request_count),
        sessionStart: r.session_start,
        sessionEnd: r.session_end,
        durationMinutes: r.session_start && r.session_end
          ? Math.round((new Date(r.session_end).getTime() - new Date(r.session_start).getTime()) / (1000 * 60))
          : 0
      })),
      tokenMetrics: {
        totalInputTokens: totalInput,
        totalOutputTokens: totalOutput,
        totalTokens: totalTokens,
        avgInputTokensPerRequest: requestCount > 0 ? Math.round(totalInput / requestCount) : 0,
        avgOutputTokensPerRequest: requestCount > 0 ? Math.round(totalOutput / requestCount) : 0
      },
      persistence: 'postgresql'
    };
  }

  public async getOverview(period = '7d') {
    if (!this.database.dbReady || !this.database.pool) {
      return this.getMemoryOverview(period);
    }

    const tf = this.getTimeFilterClause(period);
    const query = `
      SELECT
        COUNT(*) FILTER (WHERE event_type = 'text_to_sql') as total_questions,
        SUM(CASE WHEN status = 'success' AND event_type = 'sql_execution' THEN 1 ELSE 0 END) as success_count,
        COUNT(*) FILTER (WHERE event_type = 'sql_execution') as execution_count,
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
    // Une même question peut être exécutée plusieurs fois : le taux se rapporte aux exécutions.
    const executionCount = Number(row.execution_count || 0);
    const successRate = executionCount > 0 ? Number(((successCount / executionCount) * 100).toFixed(1)) : 0;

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
    if (!this.database.dbReady || !this.database.pool) return this.getMemoryLlmAnalytics(period);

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
      return this.getMemoryQueryAnalytics(period);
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
    if (!this.database.dbReady || !this.database.pool) return this.getMemoryFeedbackAnalytics(period);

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

    return { positive, negative, total, satisfactionRate };
  }

  public async getHistory(period = '7d', limit = 50) {
    if (!this.database.dbReady || !this.database.pool) return this.getMemoryHistory(period, limit);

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

  public async recordUserFeedback(traceId: string, score: number, userId: string): Promise<boolean> {
    if (!this.database.dbReady || !this.database.pool) {
      const event = this.memoryEvents.find(
        (item) => item.traceId === traceId && item.userId === userId && item.eventType === 'text_to_sql'
      );
      if (!event) return false;
      event.feedbackScore = score;
      return true;
    }
    const result = await this.database.pool.query(
      `UPDATE ai_monitoring_events
       SET feedback_score = $1
       WHERE trace_id = $2 AND user_id = $3 AND event_type = 'text_to_sql'`,
      [score, traceId, userId]
    );
    return (result.rowCount || 0) > 0;
  }
}
