import { buildGenerateGraph, GeneratePorts, initialGenerateState } from '../src/copilot/pipeline/generate.graph';
import { runGraph } from '../src/copilot/pipeline/graph';
import { cacheMatches, SemanticQueryCacheService } from '../src/copilot/semantic-query-cache.service';

describe('SemanticQueryCacheService', () => {
  let service: SemanticQueryCacheService;
  let databaseServiceMock: any;
  let llmRegistryServiceMock: any;
  let approvedQueryServiceMock: any;

  beforeEach(() => {
    databaseServiceMock = {
      dbReady: true,
      pool: {
        query: jest.fn().mockResolvedValue({ rowCount: 1, rows: [{ question: 'Test question', sql: 'SELECT * FROM test', similarity: 0.95 }] })
      }
    };

    llmRegistryServiceMock = {
      embed: jest.fn().mockResolvedValue({ modelId: 'test-model', model: 'bge-m3', dimensions: 3, vectors: [[0.1, 0.2, 0.3]] })
    };

    approvedQueryServiceMock = {
      isApproved: jest.fn().mockResolvedValue(true)
    };

    // @nestjs/testing n'est pas une dépendance du projet : instanciation directe.
    service = new SemanticQueryCacheService(databaseServiceMock, llmRegistryServiceMock, approvedQueryServiceMock);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should find similar cached query when approved and similarity >= threshold', async () => {
    const sql = await service.findSimilarCachedQuery('user-1', 'ds-1', 'Test question', 0.92);
    expect(sql).toBe('SELECT * FROM test');
    expect(approvedQueryServiceMock.isApproved).toHaveBeenCalledWith('user-1', 'ds-1', 'SELECT * FROM test');
  });

  it('should not return cached query if not approved', async () => {
    approvedQueryServiceMock.isApproved.mockResolvedValueOnce(false);
    const sql = await service.findSimilarCachedQuery('user-1', 'ds-1', 'Test question', 0.92);
    expect(sql).toBeNull();
  });

  it('should cache query with user isolation and model tracking', async () => {
    await service.cacheQuery('user-1', 'ds-1', 'Test question', 'SELECT * FROM test');
    expect(databaseServiceMock.pool.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO app_semantic_query_cache'),
      expect.arrayContaining(['user-1', 'ds-1', 'Test question', 'SELECT * FROM test', '[0.1,0.2,0.3]', 'test-model'])
    );
  });
});

describe('cache sémantique des requêtes', () => {
  const sql2024 = "SELECT SUM(quantity) AS volume_vendu FROM public.fact_sales JOIN public.dim_date ON fact_sales.date_id = dim_date.date_id WHERE dim_date.year = 2024 LIMIT 1";

  it('ne réutilise pas un SQL dont l’année ou la valeur filtrée diffère', () => {
    expect(cacheMatches('le produit le plus vendu en 2025', 'le produit le plus vendu en 2024', sql2024)).toBe(false);
    expect(cacheMatches('Quel est le produit le plus vendu en 2024 ?', 'le produit le plus vendu en 2024', sql2024)).toBe(true);
    const casa = "SELECT SUM(amount) AS ca FROM public.fact_sales WHERE region ILIKE '%Casablanca%' LIMIT 1";
    expect(cacheMatches('chiffre d’affaires à Rabat', 'chiffre d’affaires à Casablanca', casa)).toBe(false);
    expect(cacheMatches('chiffre d’affaires de casablanca', 'chiffre d’affaires à Casablanca', casa)).toBe(true);
  });

  const user = { id: 'usr_1', email: 'a@b.c', role: 'analyst' } as any;
  const plan = { sql: sql2024 } as any;
  const ports = (cachedPlan: GeneratePorts['cachedPlan'], followUp = false) => {
    const calls = { llm: 0, cached: [] as string[] };
    const p: GeneratePorts = {
      resolveSession: () => ({ sessionId: 's1' }),
      getContext: async () => null,
      resolveFollowUp: () => ({ isFollowUp: followUp, action: 'none' }) as any,
      saveMemoryAnswer: async () => undefined,
      classify: () => ({ category: 'IN_SCOPE_BI' }) as any,
      getLayer: async () => ({ tables: [], kpis: [] }) as any,
      search: async () => [],
      validateScope: () => ({ ok: true }) as any,
      invalidResult: () => ({ status: 'cannot_answer' }) as any,
      preferBusinessPlan: () => false,
      semanticPlan: () => null,
      llmPlan: async () => { calls.llm++; return { plan, warnings: [], provider: 'groq', model: 'm', validation: { ok: true, warnings: [] } } as any; },
      cachedPlan: async (...args) => { calls.cached.push(args[2]); return cachedPlan(...args); },
      cacheSql: async (_u, _d, q) => { calls.cached.push(`stored:${q}`); },
      datasourceContext: async () => undefined,
      validate: () => ({ ok: true, warnings: [] }) as any,
      saveContext: async () => undefined,
      result: (kind, state) => ({ status: kind === 'ok' ? 'ok' : 'cannot_answer', sql: state.plan?.sql, monitoringUsage: state.monitoringUsage }) as any
    };
    return { p, calls };
  };
  const run = (p: GeneratePorts, provider?: any) =>
    runGraph(buildGenerateGraph(p), initialGenerateState({ user, question: 'le produit le plus vendu en 2024', datasourceId: 'ds_1', provider }));

  it('une question déjà posée reprend le SQL du cache sans appeler le modèle', async () => {
    const { p, calls } = ports(async () => plan);
    const final = await run(p);
    expect(calls.llm).toBe(0);
    expect(final.result?.status).toBe('ok');
    expect(final.result?.monitoringUsage?.provider).toBe('semantic-cache');
  });

  it('sans résultat en cache, le modèle répond et son SQL est mis en cache', async () => {
    const { p, calls } = ports(async () => null);
    await run(p);
    expect(calls.llm).toBe(1);
    expect(calls.cached).toContain('stored:le produit le plus vendu en 2024');
  });

  it('un modèle choisi explicitement ou une question de suivi ne passent pas par le cache', async () => {
    const explicit = ports(async () => plan);
    await run(explicit.p, 'groq');
    expect(explicit.calls.llm).toBe(1);
    const followUp = ports(async () => plan, true);
    await run(followUp.p);
    expect(followUp.calls.llm).toBe(1);
    expect(followUp.calls.cached).toEqual([]);
  });
});
