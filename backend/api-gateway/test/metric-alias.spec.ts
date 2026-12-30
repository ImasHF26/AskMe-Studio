import { TextToSqlGeneratorService } from '../src/copilot/text-to-sql-generator.service';
import { SqlSecurityGuardService } from '../src/copilot/sql-security-guard.service';
import { StatisticalForecastService } from '../src/copilot/statistical-forecast.service';
import { SemanticModelingService } from '../src/semantic-layer/semantic-modeling.service';
import { SemanticVectorService } from '../src/semantic-layer/semantic-vector.service';

// Couche d'un fichier importé quelconque (pas un cas de vente) : le nom du résultat vient de la colonne, pas du métier supposé.
const column = (technicalName: string, semanticType: string, dataType: string) => ({
  id: `scl_${technicalName}`, technicalName, businessName: technicalName, semanticType, dataType, isNullable: true
});
const layer: any = {
  tables: [
    {
      id: 'stb_f', technicalName: 'f_ds_1.fichier_brut', businessName: 'Fichier Brut', description: '', tableType: 'fact',
      columns: [
        column('region', 'dimension', 'text'),
        column('agence', 'dimension', 'bigint'),
        column('montant', 'measure', 'numeric'),
        column('quantite', 'measure', 'bigint'),
        column('date_col', 'date', 'date')
      ]
    }
  ],
  kpis: [],
  synonyms: [],
  relationships: []
};

describe('Nom de la mesure dans le SQL généré', () => {
  const guard = new SqlSecurityGuardService();
  const semanticVector = Object.create(SemanticVectorService.prototype);
  const semanticModeling = Object.assign(Object.create(SemanticModelingService.prototype), { semanticVector });
  const generator = new TextToSqlGeneratorService(
    {} as any, {} as any, semanticModeling, semanticVector, guard, {} as any, {} as any, {} as any, new StatisticalForecastService()
  ) as any;

  it.each([
    ['montant total par region', 'total_montant'],
    ['quantite moyenne par region', 'moyenne_quantite']
  ])('« %s » → %s, jamais un nom de vente', (question, alias) => {
    const plan = generator.buildSemanticQueryPlan(question, layer);
    expect(plan.sql).toContain(`AS "${alias}"`);
    expect(plan.sql).not.toMatch(/chiffre_affaires|nombre_ventes|quantite_vendue/);
    expect(guard.validateSemanticSql(plan.sql, layer, plan).ok).toBe(true);
  });

  it('« moyenne » par une dimension de la même table calcule une moyenne, pas une somme', () => {
    const plan = generator.buildSemanticQueryPlan('quantite moyenne par agence', layer);
    expect(plan.sql).toMatch(/AVG\("?quantite"?\)/);
    expect(plan.sql).not.toMatch(/SUM\(/);
    expect(plan.sql).toContain('AS "moyenne_quantite"');
    expect(guard.validateSemanticSql(plan.sql, layer, plan).ok).toBe(true);
  });

  it('une moyenne l’emporte sur un indicateur de somme de la même colonne', () => {
    const withKpi = { ...layer, kpis: [{ id: 'k1', name: 'Total quantite', sqlFormula: 'SUM(quantite)', description: '', formatting: 'number' }] };
    const plan = generator.buildSemanticQueryPlan('quantite moyenne par agence', withKpi);
    expect(plan.sql).toMatch(/AVG\("?quantite"?\)/);
  });

  it('avec les indicateurs générés pour le fichier, un comptage reste un comptage et une moyenne une moyenne', () => {
    const kpis = [
      ['Total Montant', 'SUM(montant)'], ['Moyenne Montant', 'AVG(montant)'], ['Total Quantite', 'SUM(quantite)'],
      ['Moyenne Quantite', 'AVG(quantite)'], ['Nombre de lignes', 'COUNT(*)']
    ].map(([name, sqlFormula], i) => ({ id: `k${i}`, name, sqlFormula, description: '', formatting: 'number' }));
    const real = { ...layer, kpis };
    expect(generator.buildSemanticQueryPlan('nombre de lignes par agence', real).sql).toMatch(/COUNT\(/);
    expect(generator.buildSemanticQueryPlan('quantite moyenne par agence', real).sql).toMatch(/AVG\("?quantite"?\)/);
    expect(generator.buildSemanticQueryPlan('montant total par agence', real).sql).toMatch(/SUM\("?montant"?\)/);
  });

  it('un indicateur de somme proposé par la recherche ne remplace pas un comptage', () => {
    const real = { ...layer, kpis: [{ id: 'k0', name: 'Total Montant', sqlFormula: 'SUM(montant)', description: '', formatting: 'number' }] };
    const hits = [{ entityType: 'kpi', entityId: 'k0', entityName: 'Total Montant', content: 'Total Montant', score: 0.5, metadata: {} }];
    const plan = generator.buildSemanticQueryPlan('nombre de lignes par agence', real, hits);
    expect(plan.sql).toMatch(/COUNT\(/);
    expect(plan.sql).not.toContain('SUM(');
  });

  it('un comptage porte le nom de la table, pas « nombre de ventes »', () => {
    const plan = generator.buildSemanticQueryPlan('nombre de lignes par agence', layer);
    expect(plan.sql).toMatch(/COUNT\(/);
    expect(plan.sql).not.toContain('nombre_de_ventes');
  });
});
