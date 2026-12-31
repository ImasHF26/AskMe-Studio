import { SemanticModelingService } from '../src/semantic-layer/semantic-modeling.service';
import { SemanticVectorService } from '../src/semantic-layer/semantic-vector.service';
import { LlmRegistryService } from '../src/llm/llm-registry.service';
import type { DatabaseService } from '../src/common/database/database.service';
import type { MetadataTable, SemanticBusinessSector } from '../src/semantic-layer/semantic.types';
import { edaSemanticHints } from '../src/datasources/file-import/eda';

const database = { dbReady: false, pool: null, semanticVectorReady: false } as unknown as DatabaseService;
const modeling = new SemanticModelingService(database, {} as never, new SemanticVectorService(database));

const table = (name: string, columns: Record<string, string>): MetadataTable =>
  ({
    name, schema: 'public', tableType: 'table', rowCount: 1000, primaryKeys: [], foreignKeys: [], indexes: [], inferredTableRole: 'fact', sampleRows: [],
    columns: Object.entries(columns).map(([column, dataType]) => ({
      name: column, dataType, isNullable: true, isPrimaryKey: false, isForeignKey: false, indexes: [], inferredBusinessRole: 'unknown',
      profile: { distinctCount: 400, distinctRatio: 0.4, nullRatio: 0, sampleValues: [] }
    }))
  }) as unknown as MetadataTable;
const propose = (meta: MetadataTable, sector: SemanticBusinessSector = 'general') => modeling.buildHeuristicSemanticProposal('d', [meta], 'fr', sector);
const types = (meta: MetadataTable) => Object.fromEntries(propose(meta).columns.map((c) => [c.technicalName, c.semanticType]));

describe('Couche sémantique proposée, tout domaine', () => {
  it('la validation par l’IA ajoute des questions suggérées à la couche, nettoyées', async () => {
    const proposal = propose(table('diabetes_brut', { glu: 'numeric', sexe: 'varchar' }));
    const ai = { suggestedQuestions: ['Glycémie moyenne par sexe ?', ' glycémie moyenne par sexe ? ', '', 42, 'x'.repeat(300), 'Q1 ?', 'Q2 ?', 'Q3 ?', 'Q4 ?', 'Q5 ?', 'Q6 ?'] };
    const stub = Object.create(modeling);
    stub.callSemanticLayerLlmStep = async () => ai;
    const next = await stub.validateSemanticLayer(proposal, 'fr', {}, [{}]);
    expect(next.questions).toEqual(['Glycémie moyenne par sexe ?', 'Q1 ?', 'Q2 ?', 'Q3 ?', 'Q4 ?', 'Q5 ?']);
  });

  it('aucun total pour un âge, un IMC ou un taux : seule la moyenne a un sens ; un montant garde son total', () => {
    const { kpis } = propose(table('patients', { age: 'numeric', imc: 'numeric', ratio_ct_hdl: 'numeric', montant_facture: 'numeric', sexe: 'varchar' }));
    const formulas = kpis.map((k) => k.sqlFormula);
    for (const column of ['age', 'imc', 'ratio_ct_hdl']) {
      expect(formulas).not.toContain(`SUM(${column})`);
      expect(formulas).toContain(`AVG(${column})`);
    }
    expect(formulas).toContain('SUM(montant_facture)');
  });

  it('les mesures que l’IA juge non additives perdent leur total et ses synonymes', () => {
    const proposal = propose(table('diabetes_brut', { pa: 'numeric', glu: 'numeric', sexe: 'varchar' }));
    const total = proposal.kpis.find((k) => k.sqlFormula === 'SUM(pa)')!;
    proposal.synonyms.push({ term: 'somme tension', mappedValue: total.name, confidence: 0.8, source: 'heuristic' });
    const next = (modeling as any).dropNonAdditiveTotals(proposal, ['pa', 'inconnue']);
    const formulas = next.kpis.map((k: { sqlFormula: string }) => k.sqlFormula);
    expect(formulas).not.toContain('SUM(pa)');
    expect(formulas).toContain('AVG(pa)');
    expect(formulas).toContain('SUM(glu)');
    expect(next.synonyms.some((s: { mappedValue: string }) => s.mappedValue === total.name)).toBe(false);
  });

  it('un KPI de l’IA à la même formule qu’un KPI existant le remplace au lieu de faire doublon', () => {
    const proposal = propose(table('diabetes_brut', { pa: 'numeric', sexe: 'varchar' }));
    const old = proposal.kpis.find((k) => k.sqlFormula === 'AVG(pa)')!;
    proposal.synonyms.push({ term: 'tension moyenne', mappedValue: old.name, confidence: 0.8, source: 'heuristic' });
    const next = (modeling as any).applyValidatedAiSuggestions(proposal, {
      kpis: [
        { name: 'Pression artérielle moyenne', sqlFormula: 'avg( pa )' },
        { name: 'Tension artérielle moyenne', sqlFormula: 'AVG(pa)' }
      ]
    });
    const averages = next.kpis.filter((k: { sqlFormula: string }) => k.sqlFormula.replace(/\s+/g, '').toUpperCase() === 'AVG(PA)');
    expect(averages.map((k: { name: string }) => k.name)).toEqual(['Pression artérielle moyenne']);
    const names = new Set(next.kpis.map((k: { name: string }) => k.name));
    expect(next.synonyms.every((s: { mappedValue: string }) => names.has(s.mappedValue) || next.columns.some((c: { technicalName: string }) => c.technicalName === s.mappedValue))).toBe(true);
    expect(next.synonyms.some((s: { term: string; mappedValue: string }) => s.term === 'Tension artérielle moyenne' && s.mappedValue === 'Pression artérielle moyenne')).toBe(true);
  });

  it('un KPI renommé par l’IA (« Imc moyen » → « IMC moyen ») garde ses synonymes valides', () => {
    const proposal = propose(table('diabetes_brut', { imc: 'numeric', sexe: 'varchar' }));
    const old = proposal.kpis.find((k) => k.sqlFormula === 'AVG(imc)')!;
    proposal.synonyms.push({ term: 'corpulence moyenne', mappedValue: old.name, confidence: 0.8, source: 'heuristic' });
    const next = (modeling as any).applyValidatedAiSuggestions(proposal, { kpis: [{ name: old.name.toUpperCase(), sqlFormula: 'AVG(imc)' }] });
    const names = new Set(next.kpis.map((k: { name: string }) => k.name));
    expect(names.has(old.name.toUpperCase())).toBe(true);
    expect(next.synonyms.filter((s: { mappedValue: string }) => s.mappedValue.toLowerCase() === old.name.toLowerCase()).every((s: { mappedValue: string }) => names.has(s.mappedValue))).toBe(true);
  });

  it('le chiffre d’affaires vient du montant total, jamais de la remise', () => {
    const { kpis, columns } = propose(table('fact_sales', { discount_amount: 'numeric', total_amount: 'numeric', tax_amount: 'numeric', category: 'varchar' }), 'sales_distribution');
    expect(kpis.filter((k) => k.name === "Chiffre d'affaires").map((k) => k.sqlFormula)).toEqual(['SUM(total_amount)']);
    expect(columns.find((c) => c.technicalName === 'discount_amount')?.businessName).not.toBe("Chiffre d'affaires");
    expect(kpis.some((k) => k.sqlFormula === 'SUM(discount_amount)')).toBe(true);
  });

  it('une colonne numérique est une mesure ; « price » et « service » ne sont pas des données personnelles', () => {
    expect(types(table('admissions', { unit_price: 'numeric', profit: 'numeric', nb_lits: 'integer', duration_days: 'integer', overtime: 'numeric', nom_service: 'varchar', type_vaccin: 'varchar' }))).toEqual({
      unit_price: 'measure', profit: 'measure', nb_lits: 'measure', duration_days: 'measure', overtime: 'measure', nom_service: 'dimension', type_vaccin: 'dimension'
    });
  });

  it('codes, années et téléphones ne deviennent pas des mesures', () => {
    const found = types(table('patients', { code_postal: 'integer', birth_year: 'integer', telephone: 'varchar', numero_chambre: 'integer' }));
    expect(Object.values(found)).not.toContain('measure');
    expect(found.birth_year).toBe('date');
  });

  it('fichier importé : les rôles de l’EDA priment sur les heuristiques de nom', () => {
    const meta = { ...table('fichier_brut', { agence: 'bigint', montant: 'numeric', region: 'text', tranche_montant: 'text' }), inferredTableRole: 'unknown' } as MetadataTable;
    const roles = { agence: 'dimension', montant: 'measure', region: 'dimension', tranche_montant: 'dimension' } as const;
    const hints = edaSemanticHints({
      tables: [{ name: 'fichier_brut', columns: Object.entries(roles).map(([name, role]) => ({ name, role })) }]
    });
    const proposal = modeling.buildHeuristicSemanticProposal('d', [meta], 'fr', 'general', hints);
    expect(Object.fromEntries(proposal.columns.map((c) => [c.technicalName, c.semanticType]))).toEqual(roles);
    expect(proposal.tables[0].tableType).toBe('fact');
    // Sans indication : l'heuristique prend « agence » pour une mesure.
    expect(types(meta).agence).toBe('measure');
  });

  it('un synonyme vise un mot entier du nom : « agence » n’est pas un âge, « capacity » pas une ville', () => {
    const { synonyms } = propose(table('sites', { agence: 'varchar', capacity: 'integer', age_client: 'integer', city: 'varchar', customers: 'varchar' }));
    const targets = (term: string) => synonyms.filter((x) => x.term === term).map((x) => x.mappedValue);
    expect(targets('âge')).toEqual(['age_client']);
    expect(targets('ville')).toEqual(['city']);
    expect(synonyms.some((x) => x.mappedValue === 'agence' && /age/i.test(x.term))).toBe(false);
    expect(synonyms.some((x) => x.mappedValue === 'capacity')).toBe(false);
    expect(synonyms.some((x) => x.mappedValue === 'customers')).toBe(true); // pluriel accepté
  });

  it('hors commerce, un total ne s’appelle pas « Chiffre d’affaires »', () => {
    expect(JSON.stringify(propose(table('matchs', { total_goals: 'integer', ticket_price: 'numeric' })))).not.toMatch(/chiffre d|vente/i);
  });
});

describe('Embeddings : un seul espace vectoriel', () => {
  it('modèle imposé indisponible : pas de bascule silencieuse vers un autre', async () => {
    const registry = new LlmRegistryService();
    const item = (id: string, priority: number, defaultFor: string[]) => ({ provider: { id, name: id, kind: 'openai', priority }, model: { id: `${id}::m`, model: 'm', defaultFor } });
    jest.spyOn(registry, 'candidates').mockResolvedValue([item('secours', 1, []), item('principal', 9, ['embedding'])] as never);
    jest.spyOn(registry as never, 'embedOpenAi' as never).mockImplementation((async (provider: { id: string }) => {
      if (provider.id === 'principal') throw new Error('panne');
      return [[1, 2]];
    }) as never);
    expect(await registry.embeddingModelId()).toBe('principal::m');
    expect(await registry.embed(['a'], 'principal::m')).toBeNull();
  });
});
