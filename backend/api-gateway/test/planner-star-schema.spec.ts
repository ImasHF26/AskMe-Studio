import * as fs from 'fs';
import * as path from 'path';
import { TextToSqlGeneratorService } from '../src/copilot/text-to-sql-generator.service';
import { SqlSecurityGuardService } from '../src/copilot/sql-security-guard.service';
import { StatisticalForecastService } from '../src/copilot/statistical-forecast.service';
import { SemanticModelingService } from '../src/semantic-layer/semantic-modeling.service';
import { SemanticVectorService } from '../src/semantic-layer/semantic-vector.service';

// Couche sémantique réellement générée par AskMe sur un entrepôt en étoile (fact_sales + dim_date, dim_employee…).
const layer = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/dwh-star-layer.json'), 'utf8'));

describe('Planificateur sur un schéma en étoile (retours utilisateur)', () => {
  const guard = new SqlSecurityGuardService();
  const semanticVector = Object.create(SemanticVectorService.prototype);
  const semanticModeling = Object.assign(Object.create(SemanticModelingService.prototype), { semanticVector });
  const generator = new TextToSqlGeneratorService(
    {} as any,
    {} as any,
    semanticModeling,
    semanticVector,
    guard,
    {} as any,
    {} as any,
    {} as any,
    new StatisticalForecastService()
  ) as any;

  it('« par année » passe par la dimension calendrier et non par « department » (le mot « par »)', () => {
    const plan = generator.buildSemanticQueryPlan("donne moi la distribution des ventes par année et prévoir l'année 2026", layer);
    expect(plan.sql).toContain('JOIN "public"."dim_date"');
    expect(plan.sql).toContain(`date_trunc('year', "public"."dim_date"."full_date")`);
    expect(plan.sql).not.toContain('department');
    expect(guard.validateSemanticSql(plan.sql, layer, plan).ok).toBe(true);
  });

  it('« département » retrouve la colonne anglaise department', () => {
    const plan = generator.buildSemanticQueryPlan("chiffre d'affaires par département", layer);
    expect(plan.sql).toContain('"public"."dim_employee"."department"');
  });

  it('l’évolution mensuelle lit les périodes les plus récentes', () => {
    const plan = generator.buildSemanticQueryPlan("évolution mensuelle du chiffre d'affaires", layer);
    expect(plan.sql).toMatch(/ORDER BY period DESC LIMIT 24;$/);
  });

  it('une prévision implique un historique par année', () => {
    const plan = generator.buildSemanticQueryPlan("prédire le chiffre d'affaires de 2026", layer);
    expect(plan.sql).toContain(`date_trunc('year'`);
  });

  it('accepte le SQL d’un LLM joignant la dimension calendrier (rejeté à tort avant)', () => {
    const sql =
      'SELECT "public"."dim_date"."year" AS "year", SUM("public"."fact_sales"."total_amount") AS "chiffre_affaires" FROM "public"."fact_sales" JOIN "public"."dim_date" ON "public"."fact_sales"."date_id" = "public"."dim_date"."date_id" GROUP BY "public"."dim_date"."year" ORDER BY "public"."dim_date"."year" LIMIT 20';
    const result = generator.buildSemanticQueryPlanFromSql('distribution des ventes par année', sql, layer);
    expect(result?.plan).toBeDefined();
    expect(guard.validateSemanticSql(result.plan.sql, layer, result.plan).ok).toBe(true);
  });

  it('sans dimension calendrier reliée, « par année » ne répond pas avec une autre dimension', () => {
    const withoutCalendar = { ...layer, tables: layer.tables.filter((table: any) => !table.technicalName.includes('dim_date')) };
    expect(generator.buildSemanticQueryPlan('ventes par année', withoutCalendar)).toBeNull();
  });
});
