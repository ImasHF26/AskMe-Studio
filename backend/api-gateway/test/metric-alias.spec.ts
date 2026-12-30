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
});
