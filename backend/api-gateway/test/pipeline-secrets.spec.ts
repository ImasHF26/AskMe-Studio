import { MemorySaver } from '@langchain/langgraph';
import { buildLlmPlanGraph, type LlmPlanPorts } from '../src/copilot/pipeline/llm-plan.graph';
import { runWithLangGraph } from '../src/copilot/pipeline/langgraph-runner';

// L'état des graphes peut être sauvegardé (checkpointer PostgreSQL) : il ne doit contenir ni clé d'API ni
// identifiants de source déchiffrés.
describe('état du pipeline sans secret', () => {
  const layer: any = { tables: [], kpis: [], synonyms: [], relationships: [] };
  const plan: any = { sql: 'SELECT 1 LIMIT 1', confidence: 1, reasoning: '' };
  const ports: LlmPlanPorts = {
    candidates: async () => [
      { provider: { id: 'p1', name: 'p1', apiKey: 'SECRET-KEY' }, model: { id: 'm', model: 'm' } } as any,
      { provider: { id: 'p2', name: 'p2', apiKey: 'SECRET-KEY' }, model: { id: 'm', model: 'm' } } as any
    ],
    requestCandidate: async (candidate) =>
      candidate.provider.id === 'p1'
        ? ({ provider: 'p1', model: 'm', requestCompleted: true, sql: '', warnings: [], confidence: 0, reasoning: '' } as any)
        : ({ provider: 'p2', model: 'm', requestCompleted: true, sql: 'SELECT 1 LIMIT 1', warnings: [], confidence: 1, reasoning: '' } as any),
    planFromSql: () => plan,
    validate: () => ({ ok: true, referencedTables: [], referencedColumns: [], warnings: [] }),
    dryRun: async () => ({ ok: true })
  };

  it('ne sauvegarde ni la clé du fournisseur ni le mot de passe de la source', async () => {
    const checkpointer = new MemorySaver();
    const final = await runWithLangGraph(
      buildLlmPlanGraph(ports, { type: 'postgresql', credentials: { username: 'u', password: 'SECRET-PASSWORD' } } as any),
      {
        question: 'q',
        layer,
        hits: [],
        requested: 'auto',
        maxRepairs: 0,
        providerIndex: 0,
        attempt: 0,
        usage: {},
        warnings: []
      } as any,
      { checkpointer, threadId: 't' }
    );

    expect(final.result?.plan).toBe(plan);
    const saved: string[] = [];
    for await (const tuple of checkpointer.list({ configurable: { thread_id: 't' } })) saved.push(JSON.stringify(tuple.checkpoint));
    expect(saved.length).toBeGreaterThan(0);
    expect(saved.join('\n')).not.toMatch(/SECRET/);
  });
});
