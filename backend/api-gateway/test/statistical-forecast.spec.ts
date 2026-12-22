import { StatisticalForecastService } from '../src/copilot/statistical-forecast.service';

describe('StatisticalForecastService', () => {
  let service: StatisticalForecastService;

  beforeEach(() => {
    service = new StatisticalForecastService();
  });

  it('should detect forecast questions accurately', () => {
    expect(service.isForecastQuestion('on pourra prédire le nombre de ventes de l’année 2026?')).toBe(true);
    expect(service.isForecastQuestion('Quelle est la prévision pour l’année prochaine ?')).toBe(true);
    expect(service.isForecastQuestion('Projeter le chiffre d’affaires pour 2027')).toBe(true);
    expect(service.isForecastQuestion('donne moi la distribution des ventes par année et prévoir l’année 2026')).toBe(true);
    expect(service.isForecastQuestion('Quel est le chiffre d’affaires en 2024 ?')).toBe(false);
  });

  it('should extract target year from question', () => {
    expect(service.extractTargetYear('prédire les ventes de 2026')).toBe(2026);
    expect(service.extractTargetYear('projection pour 2028')).toBe(2028);
    expect(service.extractTargetYear('quel est le total ?')).toBeUndefined();
  });

  it('should compute linear regression and predict future point when history is sufficient', () => {
    const columns = ['annee', 'nombre_ventes'];
    const rows = [
      { annee: 2023, nombre_ventes: 16 },
      { annee: 2024, nombre_ventes: 20 },
      { annee: 2025, nombre_ventes: 24 }
    ];

    const result = service.applyForecast('prédire les ventes pour 2026', columns, rows);

    expect(result.isForecastRequested).toBe(true);
    expect(result.hasSufficientHistory).toBe(true);
    expect(result.predictedValue).toBe(28);
    expect(result.slope).toBe(4);
    expect(result.rSquared).toBe(1);
    expect(result.enrichedRows.length).toBe(4);
    // Même format que l'historique : le graphique place la prévision après 2025 ; « Type » la distingue.
    expect(result.enrichedRows[3]).toEqual({
      annee: 2026,
      nombre_ventes: 28,
      Type: 'Prévision'
    });
  });

  it('prévoit le mois suivant sur une série mensuelle de dates, au format des dates', () => {
    const rows = [1, 2, 3, 4, 5, 6].map((m) => ({ date_vente: `2025-0${m}-01`, chiffre_affaires: 10 * m }));
    const result = service.applyForecast('prévision du chiffre d’affaires mensuel', ['date_vente', 'chiffre_affaires'], rows);
    expect(result.hasSufficientHistory).toBe(true);
    expect(result.enrichedRows.slice(6)).toEqual([{ date_vente: '2025-07-01', chiffre_affaires: 70, Type: 'Prévision' }]);
    expect(result.slope).toBe(10);
  });

  it('prévoit chaque mois jusqu’à décembre de l’année demandée', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ mois: `2025-${String(i + 1).padStart(2, '0')}`, total: 100 + i }));
    const result = service.applyForecast('évolution mensuelle et prévision 2026', ['mois', 'total'], rows);
    const forecast = result.enrichedRows.filter((row) => row.Type === 'Prévision');
    expect(forecast.map((row) => row.mois)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`));
    expect(forecast[11].total).toBe(123);
    expect(result.predictedValue).toBe(123);
    expect(result.targetPeriodLabel).toBe('2026-12');
  });

  it('prévoit sur des colonnes année, trimestre et mois séparées', () => {
    const rows = [10, 11, 12].map((m, i) => ({ annee: 2025, trimestre: 4, mois: m, ca: 50 + 5 * i }));
    const result = service.applyForecast('prévois les ventes du mois prochain', ['annee', 'trimestre', 'mois', 'ca'], rows);
    expect(result.enrichedRows[3]).toEqual({ annee: 2026, trimestre: 1, mois: 1, ca: 65, Type: 'Prévision' });
  });

  it('should handle insufficient history gracefully with clear explanation', () => {
    const columns = ['annee', 'nombre_ventes'];
    const rows = [{ annee: 2025, nombre_ventes: 24 }];

    const result = service.applyForecast('prédire les ventes pour 2026', columns, rows);

    expect(result.isForecastRequested).toBe(true);
    expect(result.hasSufficientHistory).toBe(false);
    expect(result.explanation).toContain('Au moins deux périodes comparables sont nécessaires');
  });
});
