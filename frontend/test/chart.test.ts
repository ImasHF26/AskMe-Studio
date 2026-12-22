import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksMonthly, chartFits, colorKeys, colorOf, MAIN_COLOR, shapeChart } from '../src/lib/chart.ts';

const brands = [
  { brand: 'A', category: 'Bikes', total: 10 },
  { brand: 'A', category: 'Parts', total: 5 },
  { brand: 'B', category: 'Bikes', total: 40 }
];

test('barres empilées : une barre par marque, une série par catégorie, totaux décroissants', () => {
  const chart = shapeChart(['brand', 'category', 'total'], brands, 'stacked_bar');
  assert.equal(chart.kind, 'stacked_bar');
  assert.deepEqual(chart.categories, ['B', 'A']);
  assert.deepEqual(chart.series, [
    { name: 'Bikes', data: [40, 10] },
    { name: 'Parts', data: [null, 5] }
  ]);
});

test('au-delà de sept séries, le reste est regroupé dans Autres', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ ville: 'X', type: `t${i}`, total: 100 - i }));
  const chart = shapeChart(['ville', 'type', 'total'], rows, 'stacked_bar');
  assert.equal(chart.series.length, 8);
  assert.deepEqual(chart.series.at(-1), { name: 'Autres', data: [93 + 92 + 91], other: true });
});

test('une moyenne ne se regroupe pas : pas de série Autres', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ ville: 'X', type: `t${i}`, note_moyenne: i }));
  assert.ok(!shapeChart(['ville', 'type', 'note_moyenne'], rows, 'grouped_bar').series.some((s) => s.other));
});

test('année et mois forment un seul axe de temps, dans l’ordre chronologique', () => {
  const rows = [
    { annee: 2025, mois: 2, total: 3 },
    { annee: 2024, mois: 12, total: 1 },
    { annee: 2025, mois: 1, total: 2 }
  ];
  const chart = shapeChart(['annee', 'mois', 'total'], rows, 'line');
  assert.equal(chart.kind, 'line');
  assert.deepEqual(chart.categories, ['Déc 2024', 'Jan 2025', 'Fév 2025']);
  assert.deepEqual(chart.series, [{ name: 'total', data: [1, 2, 3] }]);
});

test('barres : tri décroissant, sauf tranches ordonnées', () => {
  const sorted = shapeChart(['ville', 'n'], [{ ville: 'a', n: 1 }, { ville: 'b', n: 9 }], 'bar');
  assert.deepEqual(sorted.categories, ['b', 'a']);
  const ranges = shapeChart(['tranche', 'n'], [{ tranche: '18-25', n: 1 }, { tranche: '26-40', n: 9 }], 'bar');
  assert.deepEqual(ranges.categories, ['18-25', '26-40']);
});

test('plusieurs mesures : une série par mesure', () => {
  const chart = shapeChart(['service', 'entrees', 'sorties'], [{ service: 'a', entrees: 4, sorties: 3 }], 'grouped_bar');
  assert.deepEqual(chart.series, [{ name: 'entrees', data: [4] }, { name: 'sorties', data: [3] }]);
});

test('nuage de points et chiffres clés', () => {
  const scatter = shapeChart(['nom', 'age', 'salaire'], [{ nom: 'x', age: '30', salaire: 100 }], 'scatter');
  assert.deepEqual(scatter.points, [{ x: 30, y: 100, label: 'x' }]);
  assert.deepEqual([scatter.xTitle, scatter.yTitle], ['age', 'salaire']);
  const kpi = shapeChart(['patients', 'lits'], [{ patients: 12, lits: 4 }], 'kpi');
  const single = shapeChart(['mode', 'cout'], [{ mode: 'Urgences', cout: 7 }], 'kpi');
  assert.deepEqual(single.kpis, [{ label: 'cout — Urgences', value: 7 }]);
  assert.deepEqual(kpi.kpis, [{ label: 'patients', value: 12 }, { label: 'lits', value: 4 }]);
});

test('un type impossible à dessiner se replie sur un type adapté', () => {
  assert.equal(shapeChart(['ville', 'n'], [{ ville: 'a', n: 1 }], 'stacked_bar').kind, 'bar');
  assert.equal(shapeChart(['brand', 'category', 'total'], brands, 'pie').kind, 'stacked_bar');
  assert.equal(shapeChart(['brand', 'category', 'total'], brands, 'line').kind, 'grouped_bar');
  assert.equal(shapeChart(['ville'], [{ ville: 'a' }], 'bar').kind, 'table');
});

test('la prévision reste signalée point par point', () => {
  const rows = [
    { mois: '2025-01', total: 1, Type: 'Historique' },
    { mois: '2025-02 (Prévision)', total: 2, Type: 'Prévision' }
  ];
  const chart = shapeChart(['mois', 'total', 'Type'], rows, 'bar');
  assert.deepEqual(chart.forecast, [false, true]);
  assert.deepEqual(chart.categories, ['2025-01', '2025-02 (Prévision)']);
});

test('un numéro qui distingue les lignes est une dimension', () => {
  const alone = shapeChart(['magasin', 'panier_moyen'], [{ magasin: 6, panier_moyen: 49.5 }, { magasin: 1, panier_moyen: 36.2 }], 'bar');
  assert.deepEqual([alone.kind, alone.categories, alone.xTitle], ['bar', ['6', '1'], 'magasin']);
  const rows = ['2026-01', '2026-02', '2026-03'].flatMap((mois) => [1, 2].map((magasin) => ({ mois, magasin, total: 10 * magasin })));
  const monthly = shapeChart(['mois', 'magasin', 'total'], rows, 'line');
  assert.equal(monthly.kind, 'line');
  assert.deepEqual(monthly.series.map((s) => s.name).sort(), ['1', '2']);
  // Détail par année : les mois masqués identifient encore les lignes, les deux mesures restent des mesures.
  const drill = [1, 2].map((mois) => ({ annee: 2025, mois, ventes: 10 * mois, retours: mois }));
  assert.deepEqual(shapeChart(['annee', 'ventes', 'retours'], drill, 'bar').series.map((s) => s.name), ['ventes', 'retours']);
});

test('une catégorie vide garde une étiquette, dans le chat (null) comme dans un widget (chaîne vide)', () => {
  for (const empty of [null, '']) {
    assert.deepEqual(shapeChart(['canal', 'n'], [{ canal: 'web', n: 9 }, { canal: empty, n: 1 }], 'bar').categories, ['web', 'N/A']);
  }
});

test('type choisi dans la palette : gardé si le résultat le permet, refusé sinon', () => {
  const columns = ['brand', 'category', 'total'];
  assert.ok(chartFits(columns, brands, 'heatmap'));
  assert.ok(chartFits(columns, brands, 'bar'));
  assert.ok(chartFits(columns, brands, 'table'));
  assert.ok(!chartFits(columns, brands, 'pie'));
  assert.ok(!chartFits(columns, brands, 'scatter'));
  assert.ok(!chartFits(['brand', 'total'], [{ brand: 'A', total: 1 }, { brand: 'B', total: 2 }], 'stacked_bar'));
});

const cities = (values: number[]) => values.map((total, i) => ({ ville: `v${i}`, total }));

test('treemap : une mesure additive et positive, le reste regroupé, sinon des barres', () => {
  const chart = shapeChart(['ville', 'total'], cities([5, 20, 10]), 'treemap');
  assert.deepEqual([chart.kind, chart.categories], ['treemap', ['v1', 'v2', 'v0']]);
  assert.equal(shapeChart(['brand', 'category', 'total'], brands, 'treemap').kind, 'treemap');
  const many = shapeChart(['ville', 'total'], cities(Array.from({ length: 40 }, () => 1)), 'treemap');
  assert.deepEqual([many.categories.length, many.categories.at(-1), many.series[0].data.at(-1)], [25, 'Autres catégories', 16]);
  assert.equal(shapeChart(['ville', 'total'], cities([5, -2, 10]), 'treemap').kind, 'bar');
  assert.equal(shapeChart(['ville', 'note_moyenne'], [{ ville: 'a', note_moyenne: 3 }, { ville: 'b', note_moyenne: 4 }], 'treemap').kind, 'bar');
  assert.equal(shapeChart(['annee', 'total'], [{ annee: 2024, total: 3 }, { annee: 2025, total: 4 }], 'treemap').kind, 'bar');
});

test('entonnoir : étapes décroissantes, sauf étapes numérotées par la requête', () => {
  const chart = shapeChart(['etape', 'n'], [{ etape: 'achat', n: 4 }, { etape: 'visite', n: 90 }, { etape: 'panier', n: 20 }], 'funnel');
  assert.deepEqual([chart.kind, chart.categories], ['funnel', ['visite', 'panier', 'achat']]);
  assert.deepEqual(shapeChart(['etape', 'n'], [{ etape: '1. visite', n: 5 }, { etape: '2. panier', n: 6 }], 'funnel').categories, ['1. visite', '2. panier']);
  assert.equal(shapeChart(['ville', 'total'], cities(Array.from({ length: 13 }, () => 1)), 'funnel').kind, 'bar');
  assert.equal(shapeChart(['brand', 'category', 'total'], brands, 'funnel').kind, 'grouped_bar');
});

test('radar : axes par catégorie, ou par critère quand il y a au moins trois mesures', () => {
  assert.deepEqual(shapeChart(['ville', 'total'], cities([5, 20, 10]), 'radar').kind, 'radar');
  assert.equal(shapeChart(['ville', 'total'], cities([5, 20]), 'radar').kind, 'bar');
  const criteria = ['produit', 'prix', 'qualite', 'service'];
  const profile = shapeChart(criteria, [{ produit: 'A', prix: 3, qualite: 5, service: 4 }, { produit: 'B', prix: 4, qualite: 2, service: 5 }], 'radar');
  assert.deepEqual([profile.kind, profile.categories], ['radar', ['prix', 'qualite', 'service']]);
  assert.deepEqual(profile.series.find((item) => item.name === 'A')?.data, [3, 5, 4]);
  // Échelles sans rapport ou case absente : un axe commun ou un zéro inventé tromperait.
  assert.equal(shapeChart(criteria, [{ produit: 'A', prix: 3000, qualite: 5, service: 4 }], 'radar').kind, 'grouped_bar');
  const holes = [...cities([1, 2, 3]).map((row) => ({ ...row, type: 'x' })), { ville: 'v0', type: 'y', total: 4 }];
  assert.equal(shapeChart(['ville', 'type', 'total'], holes, 'radar').kind, 'grouped_bar');
});

test('jauge : un pourcentage ou une valeur face à son objectif, jamais un maximum inventé', () => {
  const gauge = (row: Record<string, string | number>) => {
    const { kind, percent } = shapeChart(Object.keys(row), [row], 'gauge');
    return [kind, percent];
  };
  assert.deepEqual(gauge({ taux_occupation: 82 }), ['gauge', 82]);
  assert.deepEqual(gauge({ ratio: 0.5 }), ['gauge', 50]);
  assert.deepEqual(gauge({ objectif: 200, ventes: 250 }), ['gauge', 125]);
  assert.deepEqual(gauge({ region: 'Nord', ventes: 50, objectif: 200 }), ['gauge', 25]);
  assert.deepEqual(gauge({ ventes: 50 }), ['kpi', null]);
  assert.deepEqual(gauge({ ventes: 50, retours: 5 }), ['kpi', null]);
  assert.deepEqual(gauge({ ventes: 50, objectif: 0 }), ['kpi', null]);
  assert.deepEqual(gauge({ taux: 0.8 }), ['kpi', null]); // 0,8 % ou 80 % ? on ne devine pas
  assert.equal(shapeChart(['ville', 'total'], cities([5, 20]), 'gauge').kind, 'bar');
});

test('jauge d’une variation : signée, vérifiée avec les deux valeurs quand elles sont là', () => {
  const gauge = (row: Record<string, string | number>) => {
    const { kind, percent, signed } = shapeChart(Object.keys(row), [row], 'gauge');
    return [kind, percent, signed];
  };
  assert.deepEqual(gauge({ ventes_2024: 20, ventes_2025: 24, variation_pct: 20 }), ['gauge', 20, true]);
  assert.deepEqual(gauge({ ventes_2024: 20, ventes_2025: 15, variance: -0.25 }), ['gauge', -25, true]);
  assert.deepEqual(gauge({ variation_pct: -12.5 }), ['gauge', -12.5, true]);
  assert.deepEqual(gauge({ ventes: 50, objectif: 200, taux_atteinte: 25 }), ['gauge', 25, false]);
  // Un écart absolu n'est pas un pourcentage.
  assert.equal(gauge({ ventes_2024: 20, ventes_2025: 24, variation: 4 })[0], 'kpi');
  assert.equal(gauge({ variation: 4 })[0], 'kpi');
});

test('couleurs au choix : une par série ou par part, une seule sinon', () => {
  const keys = (columns: string[], rows: Array<Record<string, string | number>>, type: Parameters<typeof shapeChart>[2]) => colorKeys(shapeChart(columns, rows, type));
  assert.deepEqual(keys(['ville', 'total'], cities([5, 20]), 'bar'), [MAIN_COLOR]);
  assert.deepEqual(keys(['ville', 'total'], cities([5, 20]), 'pie'), ['v1', 'v0']);
  assert.deepEqual(keys(['brand', 'category', 'total'], brands, 'stacked_bar'), ['Bikes', 'Parts']);
  assert.deepEqual(keys(['brand', 'category', 'total'], brands, 'heatmap'), [MAIN_COLOR]);
  assert.deepEqual(keys(['taux'], [{ taux: 82 }], 'gauge'), [MAIN_COLOR]);
  assert.deepEqual(keys(['ville', 'total'], cities([5, 20]), 'table'), []);
  // La configuration d'un widget est modifiable à la main : seule une vraie couleur est utilisée.
  assert.deepEqual([colorOf({ a: '#FF0000' }, 'a', 'x'), colorOf({ a: 'url(//x)' }, 'a', 'x'), colorOf(undefined, 'a', 'x'), colorOf({}, 'constructor', 'x')], ['#FF0000', 'x', 'x', 'x']);
});

test('une question mensuelle ouvre le graphique sur tous les mois', () => {
  for (const q of ['Montre les ventes mensuelles', 'évolution par mois', 'chiffre d’affaires mensuel 2025', 'monthly sales']) assert.equal(asksMonthly(q), true, q);
  for (const q of ['ventes par année', 'le produit le plus vendu en 2025', 'moisson de données', undefined]) assert.equal(asksMonthly(q), false, String(q));
  // Année + mois sans trimestre : une seule courbe continue, mois par mois.
  const rows = [2023, 2024].flatMap((annee) => [1, 2].map((mois) => ({ annee, mois, total: mois })));
  assert.deepEqual(shapeChart(['annee', 'mois', 'total'], rows, 'line').categories, ['Jan 2023', 'Fév 2023', 'Jan 2024', 'Fév 2024']);
});

test('des périodes au 1er janvier s’affichent en années', () => {
  const chart = shapeChart(['periode', 'total_montant', 'Type'], [
    { periode: '2024-01-01', total_montant: 104000, Type: 'Historique' },
    { periode: '2025-01-01', total_montant: 96000, Type: 'Historique' },
    { periode: '2026-01-01', total_montant: 88000, Type: 'Prévision' }
  ], 'bar');
  assert.deepEqual(chart.categories, ['2024', '2025', '2026']);
  assert.deepEqual(chart.forecast, [false, false, true]);
  assert.deepEqual(chart.keys, [['2024-01-01'], ['2025-01-01'], ['2026-01-01']]);
});
