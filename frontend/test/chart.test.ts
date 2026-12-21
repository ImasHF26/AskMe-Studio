import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartFits, shapeChart } from '../src/lib/chart.ts';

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
