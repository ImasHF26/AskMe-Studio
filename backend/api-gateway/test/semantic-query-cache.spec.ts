import { SemanticQueryCacheService } from '../src/copilot/semantic-query-cache.service';

describe('SemanticQueryCacheService', () => {
  let service: SemanticQueryCacheService;
  let databaseServiceMock: any;
  let llmRegistryServiceMock: any;
  let approvedQueryServiceMock: any;

  beforeEach(() => {
    databaseServiceMock = {
      dbReady: true,
      pool: {
        query: jest.fn().mockResolvedValue({ rowCount: 1, rows: [{ sql: 'SELECT * FROM test', similarity: 0.95 }] })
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
