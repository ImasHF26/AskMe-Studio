// Calculs du rapport d'évaluation (scripts/eval-report.cjs) : tables du SQL, rappel et précision.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const report = require('../../../scripts/eval-report.cjs');

describe('eval-report', () => {
  it('extrait les tables du FROM et des JOIN, avec ou sans schéma et guillemets', () => {
    const sql =
      'SELECT "dw"."dim_client"."nom_client", SUM("dw"."f_ventes"."montant_total") FROM "dw"."f_ventes" ' +
      'JOIN "dw"."dim_client" ON "dw"."f_ventes"."sk_client" = "dw"."dim_client"."sk_client" LEFT JOIN products p ON 1=1';
    expect(report.sqlTables(sql).sort()).toEqual(['dim_client', 'f_ventes', 'products']);
  });

  it('ignore les noms dans les chaînes et les sous-requêtes sans table', () => {
    expect(report.sqlTables("SELECT 'from x' AS a FROM \"orders\" WHERE c ILIKE 'join y'")).toEqual(['orders']);
  });

  it('calcule rappel et précision, et rend null sans tables attendues', () => {
    expect(report.recallPrecision(['orders', 'customers'], ['orders', 'products'])).toEqual({ recall: 0.5, precision: 0.5 });
    expect(report.recallPrecision(['orders'], [])).toEqual({ recall: 0, precision: null });
    expect(report.recallPrecision(undefined, ['orders'])).toBeNull();
  });

  it('déduit les tables des résultats de recherche (tables et colonnes, pas les KPI)', () => {
    const hits = [
      { entityType: 'table', metadata: { technicalName: 'customers' } },
      { entityType: 'column', metadata: { tableTechnicalName: 'orders' } },
      { entityType: 'kpi', metadata: {} },
      { entityType: 'column', metadata: { tableTechnicalName: 'customers' } }
    ];
    expect(report.hitTables(hits).sort()).toEqual(['customers', 'orders']);
  });
});
