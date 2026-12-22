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

  it('un synonyme trouvé par la recherche amène sa table : le produit est nommé, pas identifié', () => {
    const hits = [
      { entityType: 'synonym', entityId: 's1', entityName: 'article', mappedValue: 'product_name', content: '', score: 0.47, metadata: { term: 'article', mappedValue: 'product_name' } },
      { entityType: 'table', entityId: 't1', entityName: 'Dim Client', mappedValue: 'public.dim_customer', content: '', score: 0.39, metadata: { technicalName: 'public.dim_customer' } }
    ];
    const tables = generator.buildTextToSqlPromptContext('le produit le plus vendu en 2025?', layer, hits).tables.map((table: any) => table.technicalName);
    expect(tables).toContain('public.dim_product');
  });

  describe('variation entre deux années citées sans le mot « année »', () => {
    const question = 'la variance entre le nombre de vente entre 2024 et 2025';
    const sql =
      'SELECT SUM(CASE WHEN public.dim_date.year = 2024 THEN 1 ELSE 0 END) AS ventes_2024, SUM(CASE WHEN public.dim_date.year = 2025 THEN 1 ELSE 0 END) AS ventes_2025, ROUND((SUM(CASE WHEN public.dim_date.year = 2025 THEN 1 ELSE 0 END) - SUM(CASE WHEN public.dim_date.year = 2024 THEN 1 ELSE 0 END)) * 100.0 / NULLIF(SUM(CASE WHEN public.dim_date.year = 2024 THEN 1 ELSE 0 END), 0), 2) AS variation_pct FROM public.fact_sales JOIN public.dim_date ON public.fact_sales.date_id = public.dim_date.date_id LIMIT 1';

    it('le modèle reçoit la table calendrier', () => {
      const tables = generator.buildTextToSqlPromptContext(question, layer, []).tables.map((table: any) => table.technicalName);
      expect(tables).toContain('public.dim_date');
    });

    it('un SQL qui oublie les années est refusé, celui qui calcule la variation est accepté', () => {
      const total = 'SELECT COUNT(sale_id) AS nombre_de_vente FROM public.fact_sales LIMIT 1';
      expect(generator.sqlMismatch(question, total, layer)).toContain('2024 et 2025');
      const result = generator.buildSemanticQueryPlanFromSql(question, sql, layer);
      expect(guard.validateSemanticSql(result.plan.sql, layer, result.plan)).toMatchObject({ ok: true });
      // Une prévision relit l'historique : l'année future n'a pas à figurer dans le SQL.
      expect(generator.sqlMismatch('prédire le nombre de ventes pour 2026', total, layer)).toBeUndefined();
    });

    it('sans modèle, la requête de secours s’abstient au lieu de compter toutes les années', () => {
      expect(generator.generatePorts().semanticPlan(question, layer, [])).toBeNull();
      expect(generator.generatePorts().semanticPlan('nombre de ventes', layer, [])).not.toBeNull();
    });
  });
});
