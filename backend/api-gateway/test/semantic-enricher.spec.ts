import { SemanticMcpEnricherService } from '../src/semantic-layer/semantic-mcp-enricher.service';
import type { LlmRegistryService } from '../src/llm/llm-registry.service';

const request = {
  datasourceId: 'd1',
  businessSector: 'general' as const,
  language: 'fr' as const,
  columns: [{ tableTechnicalName: 'matchs', technicalName: 'buts', businessName: 'buts', dataType: 'integer', semanticType: 'measure' as const, isNullable: false, confidence: 1, source: 'metadata' as const }],
  kpis: [],
  synonyms: []
};
const candidate = (id: string) => ({ provider: { id, name: id }, model: { id, model: id } });
const good = '```json\n{"columns":[{"technicalName":"buts","tableTechnicalName":"matchs","suggestedBusinessName":"Buts marqués","description":"d"}],"kpis":[],"synonyms":[],"sectorInsights":[]}\n```';

const enricherWith = (answers: Record<string, string>, calls: Array<Record<string, unknown>> = []) =>
  new SemanticMcpEnricherService({
    candidates: async () => Object.keys(answers).map(candidate),
    isCoolingDown: () => false,
    chat: async (chosen: { model: { model: string } }, options: Record<string, unknown>) => {
      calls.push(options);
      return { content: answers[chosen.model.model], model: chosen.model.model };
    }
  } as unknown as LlmRegistryService);

describe('SemanticMcpEnricherService', () => {
  it('passe au modèle suivant quand la réponse est un JSON tronqué', async () => {
    const result = await enricherWith({ coupe: good.slice(8, 60), suivant: good }).enrich(request);
    expect(result.model).toBe('suivant');
    expect(result.columns[0].suggestedBusinessName).toBe('Buts marqués');
  });

  it('ne parle pas de ventes quand le domaine n’est pas précisé', async () => {
    const calls: Array<Record<string, unknown>> = [];
    await enricherWith({ m: good }, calls).enrich(request);
    expect(`${calls[0].system} ${calls[0].user}`).not.toMatch(/vente|sales|chiffre d/i);
    const fallback = await enricherWith({}).enrich(request);
    expect(JSON.stringify(fallback)).not.toMatch(/vente|sales|chiffre d/i);
  });
});
