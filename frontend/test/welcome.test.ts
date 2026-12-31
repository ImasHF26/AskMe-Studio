import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layerStats, sourceSuggestions, welcomeSuggestions } from '../src/lib/welcome.ts';
import type { SemanticLayer } from '../src/types/index.ts';

const col = (technicalName: string, businessName: string, semanticType: string) =>
  ({ id: technicalName, technicalName, businessName, semanticType, dataType: 'text', isNullable: true }) as never;

const layer: SemanticLayer = {
  tables: [
    { id: 'f', technicalName: 'fact_sales', businessName: 'Ventes', description: '', tableType: 'fact', columns: [col('order_date', 'Date de commande', 'date'), col('quantity', 'Quantité', 'measure'), col('customer_email', 'E-mail', 'sensitive')] },
    { id: 'p', technicalName: 'dim_product', businessName: 'Produit', description: '', tableType: 'dimension', columns: [col('product_name', 'Produit', 'dimension'), col('product_id', 'Identifiant', 'identifier')] },
    { id: 'r', technicalName: 'dim_region', businessName: 'Région', description: '', tableType: 'dimension', columns: [col('region_name', 'Région', 'attribute')] }
  ],
  kpis: [
    { id: 'k1', name: 'Volume vendu', sqlFormula: 'SUM(quantity)', description: '', formatting: 'number' },
    { id: 'k2', name: "Chiffre d'affaires", sqlFormula: 'SUM(amount)', description: '', formatting: 'currency' }
  ],
  synonyms: [{ id: 's', term: 'ventes', mappedValue: 'fact_sales' }],
  relationships: []
};

test('les suggestions viennent des KPI, dimensions et dates de la source', () => {
  assert.deepEqual(sourceSuggestions(layer, 'fr'), [
    'Volume vendu par mois',
    'Top 5 produit par volume vendu',
    "Chiffre d'affaires par région",
    'Volume vendu : prévision sur les 3 prochains mois'
  ]);
});

test('sans date, ni suggestion mensuelle ni prévision', () => {
  const noDate = { ...layer, tables: layer.tables.map((t) => ({ ...t, columns: t.columns.filter((c) => c.semanticType !== 'date') })) };
  assert.deepEqual(sourceSuggestions(noDate, 'fr'), ['Top 5 produit par volume vendu', "Chiffre d'affaires par région"]);
});

test('sans KPI, les mesures servent de total ; une colonne sensible ou un identifiant ne sont jamais proposés', () => {
  const s = sourceSuggestions({ ...layer, kpis: [] }, 'en');
  assert.deepEqual(s, ['Total quantité by month', 'Top 5 produit by total quantité', 'Total quantité by région', 'Total quantité: 3-month forecast']);
  assert.ok(s.every((q) => !/e-mail|identifiant/i.test(q)));
});

test('un sigle garde ses majuscules au milieu de la phrase', () => {
  const s = sourceSuggestions({ ...layer, kpis: [{ id: 'k', name: 'CA net', sqlFormula: 'x', description: '', formatting: 'currency' }] }, 'fr');
  assert.equal(s[1], 'Top 5 produit par CA net');
});

test('une couche vide ne propose rien (le chat garde alors ses suggestions générales)', () => {
  assert.deepEqual(sourceSuggestions({ tables: [], kpis: [], synonyms: [], relationships: [] }, 'fr'), []);
});

test('les compteurs de la carte source', () => {
  assert.deepEqual(layerStats(layer), { tables: 3, kpis: 2, synonyms: 1, relationships: 0 });
});

test('les questions suggérées par l’IA dans la couche passent avant les modèles, 4 au plus', () => {
  const questions = ['Glycémie moyenne par sexe ?', 'IMC moyen par tranche d’âge ?', 'Q3 ?', 'Q4 ?', 'Q5 ?'];
  assert.deepEqual(welcomeSuggestions({ ...layer, questions }, 'fr'), questions.slice(0, 4));
  assert.deepEqual(welcomeSuggestions({ ...layer, questions: [] }, 'fr'), sourceSuggestions(layer, 'fr'));
});
