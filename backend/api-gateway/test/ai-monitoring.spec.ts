import { AIMonitoringService } from '../src/monitoring/ai-monitoring.service';
import { DatabaseService } from '../src/common/database/database.service';

describe('AIMonitoringService feedback', () => {
  it('records a score only on the matching user Text-to-SQL trace', async () => {
    const query = jest.fn().mockResolvedValue({ rowCount: 1 });
    const service = new AIMonitoringService({
      dbReady: true,
      pool: { query }
    } as unknown as DatabaseService);

    await expect(service.recordUserFeedback('trace-1', 1, 'user-1')).resolves.toBe(true);

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("user_id = $3 AND event_type = 'text_to_sql'"),
      [1, 'trace-1', 'user-1']
    );
  });

  it('records feedback in memory when database persistence is disabled', async () => {
    const service = new AIMonitoringService({
      dbReady: false,
      pool: null
    } as unknown as DatabaseService);

    await service.recordEvent({
      traceId: 'trace-1',
      userId: 'user-1',
      eventType: 'text_to_sql',
      status: 'success'
    });

    await expect(service.recordUserFeedback('trace-1', -1, 'user-1')).resolves.toBe(true);
    await expect(service.getFeedbackAnalytics('all')).resolves.toEqual({
      positive: 0,
      negative: 1,
      total: 1,
      satisfactionRate: 0
    });
  });
});

describe('AIMonitoringService cost estimation', () => {
  it('returns zero cost for the local Ollama provider', () => {
    const service = new AIMonitoringService({} as DatabaseService);
    expect(service.calculateEstimatedCost('ollama', 'qwen2.5-coder:7b', 1000, 500)).toBe(0);
  });

  it('estimates cost from provider token rates', () => {
    const service = new AIMonitoringService({} as DatabaseService);
    // Groq rates: $0.00005 / 1k input, $0.00008 / 1k output
    const cost = service.calculateEstimatedCost('groq', 'llama-3.1-8b-instant', 2000, 1000);
    expect(cost).toBeCloseTo((2000 / 1000) * 0.00005 + (1000 / 1000) * 0.00008, 6);
  });

  it('returns undefined when no tokens are consumed', () => {
    const service = new AIMonitoringService({} as DatabaseService);
    expect(service.calculateEstimatedCost('groq', 'llama-3.1-8b-instant', 0, 0)).toBeUndefined();
  });
});

describe('AIMonitoringService event recording', () => {
  it('persists the session_id column when recording an event', async () => {
    const query = jest.fn().mockResolvedValue({ rowCount: 1 });
    const service = new AIMonitoringService({
      dbReady: true,
      pool: { query }
    } as unknown as DatabaseService);

    await service.recordEvent({
      userId: 'user-1',
      sessionId: 'sess-1',
      provider: 'groq',
      model: 'llama-3.1-8b-instant',
      eventType: 'text_to_sql',
      status: 'success',
      responseTimeMs: 1200,
      inputTokens: 500,
      outputTokens: 200
    });

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('session_id');
    // session_id is the 19th placeholder ($19)
    expect(params[18]).toBe('sess-1');
  });
});

describe('AIMonitoringService performance metrics', () => {
  it('returns zeroed metrics when database is unavailable', async () => {
    const service = new AIMonitoringService({
      dbReady: false,
      pool: null
    } as unknown as DatabaseService);

    const metrics = await service.getPerformanceMetrics('7d');
    expect(metrics.p50LatencyMs).toBe(0);
    expect(metrics.p95LatencyMs).toBe(0);
    expect(metrics.p99LatencyMs).toBe(0);
    expect(metrics.modelPerformance).toEqual([]);
    expect(metrics.persistence).toBe('memory');
  });

  it('computes P50/P95/P99 from stored response times', async () => {
    // 100 events with response times 1..100 ms
    const rows = Array.from({ length: 100 }, (_, i) => ({
      response_time_ms: i + 1,
      llm_latency_ms: i + 1,
      sql_execution_time_ms: 1
    }));
    const query = jest.fn((sql: string) => {
      if (sql.includes('GROUP BY model, provider')) {
        return Promise.resolve({
          rows: [
            {
              model: 'llama-3.1-8b-instant',
              provider: 'groq',
              request_count: '100',
              avg_response_ms: '50.5',
              avg_llm_ms: '50.5',
              avg_sql_ms: '1'
            }
          ]
        });
      }
      if (sql.includes('AVG(response_time_ms) as avg_response')) {
        return Promise.resolve({
          rows: [{ avg_response: '50.5', avg_llm: '50.5', avg_sql: '1' }]
        });
      }
      return Promise.resolve({ rows });
    });
    const service = new AIMonitoringService({
      dbReady: true,
      pool: { query }
    } as unknown as DatabaseService);

    const metrics = await service.getPerformanceMetrics('7d');

    expect(metrics.p50LatencyMs).toBe(51);
    expect(metrics.p95LatencyMs).toBe(96);
    expect(metrics.p99LatencyMs).toBe(100);
    expect(metrics.averageLatencyMs).toBe(51); // round(50.5)
    expect(metrics.modelPerformance).toHaveLength(1);
    expect(metrics.modelPerformance[0].model).toBe('llama-3.1-8b-instant');
    expect(metrics.modelPerformance[0].avgResponseMs).toBe(51);
  });
});

describe('AIMonitoringService cost metrics', () => {
  it('returns zeroed metrics when database is unavailable', async () => {
    const service = new AIMonitoringService({
      dbReady: false,
      pool: null
    } as unknown as DatabaseService);

    const metrics = await service.getCostMetrics('7d');
    expect(metrics.totalCostUsd).toBe(0);
    expect(metrics.costPerUser).toEqual([]);
    expect(metrics.costPerModel).toEqual([]);
    expect(metrics.costPerSession).toEqual([]);
    expect(metrics.persistence).toBe('memory');
  });

  it('aggregates tokens, costs per user, model and session', async () => {
    const query = jest.fn((sql: string) => {
      if (sql.includes('GROUP BY user_id')) {
        return Promise.resolve({
          rows: [
            {
              user_id: 'user-1',
              user_cost: '0.0021',
              user_input_tokens: '30000',
              user_output_tokens: '5000',
              user_request_count: '10'
            }
          ]
        });
      }
      if (sql.includes('GROUP BY provider, model')) {
        return Promise.resolve({
          rows: [
            {
              provider: 'groq',
              model: 'llama-3.1-8b-instant',
              model_cost: '0.0021',
              model_input_tokens: '30000',
              model_output_tokens: '5000',
              model_request_count: '10'
            }
          ]
        });
      }
      if (sql.includes('GROUP BY session_id, user_id')) {
        return Promise.resolve({
          rows: [
            {
              session_id: 'sess-1',
              user_id: 'user-1',
              session_cost: '0.0021',
              session_tokens: '35000',
              session_request_count: '10',
              session_start: '2026-12-01T10:00:00.000Z',
              session_end: '2026-12-01T10:30:00.000Z'
            }
          ]
        });
      }
      // totals query
      return Promise.resolve({
        rows: [
          {
            total_input: '30000',
            total_output: '5000',
            total_tokens: '35000',
            total_cost: '0.0021',
            request_count: '10'
          }
        ]
      });
    });

    const service = new AIMonitoringService({
      dbReady: true,
      pool: { query }
    } as unknown as DatabaseService);

    const metrics = await service.getCostMetrics('7d');

    expect(metrics.totalCostUsd).toBeCloseTo(0.0021, 4);
    expect(metrics.costPerRequest).toBeCloseTo(0.00021, 6);
    expect(metrics.tokenMetrics.totalInputTokens).toBe(30000);
    expect(metrics.tokenMetrics.totalOutputTokens).toBe(5000);
    expect(metrics.tokenMetrics.avgInputTokensPerRequest).toBe(3000);
    expect(metrics.tokenMetrics.avgOutputTokensPerRequest).toBe(500);
    expect(metrics.costPerUser[0].userId).toBe('user-1');
    expect(metrics.costPerModel[0].model).toBe('llama-3.1-8b-instant');
    expect(metrics.costPerSession[0].sessionId).toBe('sess-1');
    expect(metrics.costPerSession[0].durationMinutes).toBe(30);
    expect(metrics.persistence).toBe('postgresql');
  });
});

describe('AIMonitoringService in-memory monitoring', () => {
  it('computes the success rate over executions, so re-running one question stays at or below 100 %', async () => {
    const service = new AIMonitoringService({ dbReady: false, pool: null } as unknown as DatabaseService);
    const base = { traceId: 't', userId: 'u', sessionId: 's', responseTimeMs: 10 };
    await service.recordEvent({ ...base, provider: 'semantic', model: 'm', eventType: 'text_to_sql', status: 'success' });
    for (const status of ['success', 'success', 'error'] as const) {
      await service.recordEvent({ ...base, provider: 'internal', model: 'sql-execution', eventType: 'sql_execution', status });
    }

    await expect(service.getOverview('all')).resolves.toMatchObject({ totalQuestions: 1, successRate: 66.7 });
  });

  it('records and aggregates events when PostgreSQL is unavailable', async () => {
    const service = new AIMonitoringService({
      dbReady: false,
      pool: null
    } as unknown as DatabaseService);

    await service.recordEvent({
      traceId: 'trace-1',
      userId: 'user-1',
      sessionId: 'session-1',
      provider: 'groq',
      model: 'llama-3.1-8b-instant',
      eventType: 'text_to_sql',
      status: 'success',
      responseTimeMs: 1000,
      llmLatencyMs: 800,
      inputTokens: 1000,
      outputTokens: 500,
      sqlStatus: 'valid',
      metadata: { usageReported: true }
    });
    await service.recordEvent({
      traceId: 'trace-1',
      userId: 'user-1',
      sessionId: 'session-1',
      provider: 'internal',
      model: 'sql-execution',
      eventType: 'sql_execution',
      status: 'success',
      responseTimeMs: 50,
      sqlExecutionTimeMs: 40
    });

    await expect(service.getOverview('all')).resolves.toMatchObject({
      totalQuestions: 1,
      successRate: 100,
      totalTokens: 1500,
      persistence: 'memory'
    });
    await expect(service.getPerformanceMetrics('all')).resolves.toMatchObject({
      averageLatencyMs: 1000,
      modelPerformance: [{ model: 'llama-3.1-8b-instant', requestCount: 1 }]
    });
    await expect(service.getCostMetrics('all')).resolves.toMatchObject({
      tokenMetrics: { totalTokens: 1500 },
      costPerSession: [{ sessionId: 'session-1', requestCount: 1 }]
    });
    await expect(service.getLlmAnalytics('all')).resolves.toMatchObject({
      providers: [{ provider: 'groq', requests: 1 }],
      models: [{ model: 'llama-3.1-8b-instant', requests: 1 }]
    });
    await expect(service.getQueryAnalytics('all')).resolves.toMatchObject({
      sqlGenerated: 1,
      sqlValidated: 1,
      sqlExecuted: 1
    });
    await expect(service.getHistory('all')).resolves.toHaveLength(2);
  });
});
