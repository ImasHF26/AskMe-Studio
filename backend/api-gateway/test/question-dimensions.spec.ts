import * as fs from 'fs';
import * as path from 'path';
import { missingDimensions, requestedDimensions, unrelatedMeasure } from '../src/copilot/question-dimensions';

const star = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/dwh-star-layer.json'), 'utf8'));

star.tables.find((t: any) => t.technicalName === 'public.dim_product').columns.push({
  id: 'brand', technicalName: 'brand', businessName: 'Marque', semanticType: 'dimension', dataType: 'text', isNullable: true
});

const column = (technicalName: string, businessName: string, semanticType: string, dataType = 'text') => ({
  id: technicalName, technicalName, businessName, semanticType, dataType, isNullable: true
});
/** Aucun rapport avec la vente : les contrôles ne doivent dépendre que de la couche sémantique. */
const hospital: any = {
  tables: [
    {
      id: 't1', technicalName: 'public.admissions', businessName: 'Hospitalisations', description: '', tableType: 'fact',
      columns: [
        column('service_id', 'Service Id', 'identifier', 'integer'),
        column('duree_sejour', 'Durée de séjour', 'measure', 'integer'),
        column('cout_soins', 'Coût des soins', 'measure', 'numeric'),
        column('mode_entree', 'Mode d’entrée', 'dimension'),
        column('date_entree', 'Date d’entrée', 'date', 'date')
      ]
    },
    {
      id: 't2', technicalName: 'public.dim_service', businessName: 'Services', description: '', tableType: 'dimension',
      columns: [column('service_id', 'Service Id', 'identifier', 'integer'), column('nom_service', 'Nom du service', 'dimension'), column('pole', 'Pôle médical', 'dimension')]
    }
  ],
  kpis: [{ id: 'k', name: 'Coût total', sqlFormula: 'SUM(cout_soins)', description: '', formatting: 'currency' }],
  synonyms: [{ id: 's', term: 'filière', mappedValue: 'pole' }],
  relationships: []
};
const names = (question: string, layer: any) => requestedDimensions(question, layer).map((item) => item.columns.map((c) => c.column.technicalName));

describe('Dimensions demandées par la question', () => {
  it('« par brand empilé par category » : les deux dimensions, dans l’ordre', () => {
    expect(names('je veux la répartition des ventes par brand empilé par category', star)).toEqual([['brand'], ['category']]);
  });

  it('fonctionne sur un autre domaine : colonne, table et synonyme', () => {
    expect(names('durée de séjour par mode d’entrée et par filière', hospital)).toEqual([['mode_entree'], ['pole']]);
    expect(names('nombre d’hospitalisations par service', hospital)[0]).toContain('nom_service');
  });

  it('n’impose rien pour un axe temporel ou un mot inconnu', () => {
    expect(names('coût des soins par mois', hospital)).toEqual([]);
    expect(names('coût des soins par chirurgien', hospital)).toEqual([]);
  });

  it('signale la dimension oubliée par le SQL', () => {
    const question = 'répartition des ventes par brand empilé par category';
    const partial = 'SELECT "public"."dim_product"."category" AS "categorie", SUM("total_amount") AS "ca" FROM "public"."fact_sales" JOIN "public"."dim_product" ON 1=1 GROUP BY "public"."dim_product"."category" LIMIT 20';
    expect(missingDimensions(question, partial, star)).toEqual(['brand']);
    const full = partial.replace('SELECT', 'SELECT "public"."dim_product"."brand",').replace('GROUP BY', 'GROUP BY "public"."dim_product"."brand",');
    expect(missingDimensions(question, full, star)).toEqual([]);
  });

  it('accepte un regroupement par position ou par alias', () => {
    const sql = 'SELECT dim_product.brand AS marque, dim_product.category AS categorie, SUM(total_amount) AS ca FROM fact_sales JOIN dim_product ON 1=1 GROUP BY 1, categorie LIMIT 100';
    expect(missingDimensions('ventes par brand et category', sql, star)).toEqual([]);
  });

  it('refuse une mesure sans rapport avec celle nommée dans la question', () => {
    const cost = 'SELECT mode_entree, SUM(cout_soins) AS x FROM admissions GROUP BY mode_entree LIMIT 20';
    expect(unrelatedMeasure('durée de séjour moyenne par mode d’entrée', cost, hospital)).toContain('Durée de séjour');
    expect(unrelatedMeasure('coût total par mode d’entrée', cost, hospital)).toBeUndefined();
    expect(unrelatedMeasure('activité par mode d’entrée', cost, hospital)).toBeUndefined();
  });
});
