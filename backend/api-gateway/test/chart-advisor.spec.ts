import { recommendChart } from '../src/copilot/chart-advisor';

const grid = (xs: string[], ss: string[], value = (i: number, j: number) => 10 + i + j) =>
  xs.flatMap((x, i) => ss.map((s, j) => ({ x, s, total: value(i, j) })));
const list = (n: number, prefix = 'v') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const type = (question: string, columns: string[], rows: any[]) => recommendChart(question, columns, rows).type;

describe('Choix du graphique à partir du résultat', () => {
  it('« par brand empilé par category » : barres empilées, brand en axe, category en série', () => {
    const rows = grid(list(5, 'marque'), list(3, 'cat')).map(({ x, s, total }) => ({ category: s, brand: x, total }));
    const chart = recommendChart('répartition des ventes par brand empilé par category', ['category', 'brand', 'total'], rows);
    expect(chart).toMatchObject({ type: 'stacked_bar', columns: ['brand', 'category', 'total'] });
    expect(chart.reason).toBeTruthy();
  });

  it('une seule valeur : chiffre clé', () => {
    expect(type('combien de patients ?', ['nb_patients'], [{ nb_patients: 42 }])).toBe('kpi');
  });

  it('série temporelle : courbe ; deux points : barres', () => {
    const rows = (n: number) => list(n).map((_, i) => ({ mois: `2026-0${i + 1}-01`, total: i }));
    expect(type('évolution', ['mois', 'total'], rows(6))).toBe('line');
    expect(type('évolution', ['mois', 'total'], rows(2))).toBe('bar');
  });

  it('une durée en jours est une mesure, pas une date', () => {
    const rows = list(4).map((service, i) => ({ service, duree_moyenne_jours: 3 + i }));
    expect(type('durée par service', ['service', 'duree_moyenne_jours'], rows)).toBe('bar');
  });

  it('parts d’un tout : secteurs si peu de parts lisibles, sinon barres', () => {
    const rows = (values: number[]) => values.map((total, i) => ({ genre: `g${i}`, total }));
    expect(type('répartition par genre', ['genre', 'total'], rows([40, 35, 25]))).toBe('pie');
    expect(type('répartition par genre', ['genre', 'total'], rows([46.6, 29.3, 14.2, 6.5, 2.9, 0.6]))).toBe('bar');
    expect(type('comparaison par genre', ['genre', 'total'], rows([40, 35, 25]))).toBe('bar');
  });

  it('une moyenne ou un taux ne se découpe pas en parts et ne s’empile pas', () => {
    expect(type('répartition du salaire moyen par genre en camembert', ['genre', 'salaire_moyen'], [{ genre: 'F', salaire_moyen: 10 }, { genre: 'H', salaire_moyen: 11 }])).toBe('bar');
    const rows = grid(list(4), list(3)).map(({ x, s, total }) => ({ x, s, taux_reussite: total }));
    expect(type('taux par x empilé par s', ['x', 's', 'taux_reussite'], rows)).toBe('grouped_bar');
  });

  it('deux dimensions : groupé pour comparer, carte de chaleur si trop de combinaisons', () => {
    expect(type('comparer x et s', ['x', 's', 'total'], grid(list(4), list(3)))).toBe('grouped_bar');
    expect(type('total par x et s', ['x', 's', 'total'], grid(list(15), list(12)))).toBe('heatmap');
  });

  it('temps et catégorie : une courbe par catégorie', () => {
    const rows = grid(['2024', '2025', '2026'], ['Nord', 'Sud']).map(({ x, s, total }) => ({ region: s, annee: Number(x), total }));
    expect(recommendChart('évolution par région', ['region', 'annee', 'total'], rows)).toMatchObject({ type: 'line', columns: ['annee', 'region', 'total'] });
  });

  it('deux mesures : nuage de points s’il y a assez d’éléments, tableau si les échelles diffèrent', () => {
    const rows = (n: number, k: number) => list(n, 'e').map((employe, i) => ({ employe, anciennete: i + 1, salaire: (i + 1) * k }));
    expect(type('corrélation entre ancienneté et salaire', ['employe', 'anciennete', 'salaire'], rows(20, 1000))).toBe('scatter');
    expect(type('ancienneté et salaire', ['employe', 'anciennete', 'salaire'], rows(4, 1000))).toBe('table');
    expect(type('ancienneté et salaire', ['employe', 'anciennete', 'salaire'], rows(4, 2))).toBe('grouped_bar');
  });

  it('respecte un type demandé s’il est compatible', () => {
    const rows = [{ genre: 'F', total: 10 }, { genre: 'H', total: 12 }];
    expect(type('total par genre en camembert', ['genre', 'total'], rows)).toBe('pie');
    expect(type('total par genre sous forme de tableau', ['genre', 'total'], rows)).toBe('table');
    expect(type('nuage de points du total par genre', ['genre', 'total'], rows)).toBe('bar');
  });

  it('texte seul, trois dimensions ou trop de catégories : tableau', () => {
    expect(type('liste des noms', ['nom', 'ville'], [{ nom: 'a', ville: 'b' }])).toBe('table');
    expect(type('x', ['a', 'b', 'c', 'total'], [{ a: 'a', b: 'b', c: 'c', total: 1 }, { a: 'z', b: 'b', c: 'c', total: 1 }])).toBe('table');
    expect(type('total par ref', ['ref', 'total'], list(80).map((ref, i) => ({ ref, total: i })))).toBe('table');
  });

  it('une seule ligne avec une dimension : un chiffre clé, pas une barre isolée', () => {
    expect(type('coût des entrées par les urgences', ['mode', 'cout'], [{ mode: 'Urgences', cout: 7 }])).toBe('kpi');
  });

  it('un numéro (magasin 1, 2, 3…) qui distingue les lignes est une dimension, pas une mesure', () => {
    const shops = [6, 1, 2, 4, 3, 5].map((magasin, i) => ({ magasin, panier_moyen: 4977.2 - 500 * i }));
    expect(recommendChart('quel est le panier moyen par magasin', ['magasin', 'panier_moyen'], shops)).toMatchObject({ type: 'bar', columns: ['magasin', 'panier_moyen'] });
    // Mesure entière placée avant : la dimension est celle que la question cite.
    const inverted = [1, 2, 3].map((magasin) => ({ ventes: 100 * magasin, magasin }));
    expect(recommendChart('ventes par magasin', ['ventes', 'magasin'], inverted)).toMatchObject({ type: 'bar', columns: ['magasin', 'ventes'] });
    const monthly = ['2026-01', '2026-02', '2026-03'].flatMap((mois) => [1, 2].map((magasin) => ({ mois, magasin, total: 10.5 * magasin })));
    expect(recommendChart('évolution par mois et par magasin', ['mois', 'magasin', 'total'], monthly)).toMatchObject({ type: 'line', columns: ['mois', 'magasin', 'total'] });
    // La relation demandée entre deux mesures reste un nuage de points.
    expect(type('nuage de points quantité et montant', ['quantite', 'montant'], [1, 2, 3, 4, 5].map((quantite) => ({ quantite, montant: 9.5 * quantite })))).toBe('scatter');
    // Deux mesures entières par catégorie : la catégorie identifie déjà chaque ligne.
    expect(type('ventes et retours par marque', ['marque', 'ventes', 'retours'], list(4).map((marque, i) => ({ marque, ventes: 20 + i, retours: 10 + i })))).toBe('grouped_bar');
  });

  it('treemap, entonnoir, radar et jauge : sur demande, si le résultat s’y prête', () => {
    const rows = list(4, 'e').map((etape, i) => ({ etape, total: 40 - 5 * i }));
    expect(type('total par etape en treemap', ['etape', 'total'], rows)).toBe('treemap');
    expect(type('entonnoir du total par etape', ['etape', 'total'], rows)).toBe('funnel');
    expect(type('total par etape sur un graphique radar', ['etape', 'total'], rows)).toBe('radar');
    expect(type('nombre de radars par etape', ['etape', 'total'], rows)).toBe('bar');
    expect(type('total par etape', ['etape', 'total'], rows)).toBe('bar');
    expect(type('total par etape en jauge', ['etape', 'total'], rows)).toBe('bar');
    expect(type('total par etape en radar', ['etape', 'total'], rows.slice(0, 2))).toBe('bar');
    expect(type('note par etape en treemap', ['etape', 'note_moyenne'], rows.map(({ etape, total }) => ({ etape, note_moyenne: total })))).toBe('bar');

    const cross = grid(list(4), list(3));
    expect(type('total par x et s en treemap', ['x', 's', 'total'], cross)).toBe('treemap');
    expect(type('total par x et s en radar', ['x', 's', 'total'], cross)).toBe('radar');
    expect(type('total par x et s en radar', ['x', 's', 'total'], cross.slice(1))).toBe('grouped_bar');
    expect(type('profil des produits en radar', ['produit', 'prix', 'qualite', 'service'], [{ produit: 'A', prix: 3, qualite: 5, service: 4 }])).toBe('radar');

    expect(type('taux d’occupation en jauge', ['taux_occupation'], [{ taux_occupation: 82 }])).toBe('gauge');
    expect(type('jauge des ventes face à l’objectif', ['ventes', 'objectif'], [{ ventes: 50, objectif: 200 }])).toBe('gauge');
    expect(type('jauge des ventes', ['ventes'], [{ ventes: 50 }])).toBe('kpi');
    const change = (variation: number) => type('variation des ventes en jauge', ['v2024', 'v2025', 'variation'], [{ v2024: 20, v2025: 24, variation }]);
    expect([change(20), change(0.2), change(4)]).toEqual(['gauge', 'gauge', 'kpi']);
    expect(type('variation en jauge', ['variation_pct'], [{ variation_pct: -12.5 }])).toBe('gauge');
  });
});
