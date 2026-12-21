/**
 * Choix du graphique à partir du résultat réel (nombre de dimensions, de mesures, de catégories, valeurs), puis de la
 * question. Règles : position et longueur avant angle et couleur (Cleveland & McGill) ; une courbe relie des points
 * ordonnés dans le temps (continuité) ; des parts ou un empilement supposent une mesure additive et positive (tout) ;
 * au-delà de 7 couleurs, les séries ne se distinguent plus (similarité) → carte de chaleur.
 */
import { comparable } from './question-dimensions';

export type ChartType =
  | 'line' | 'area' | 'bar' | 'grouped_bar' | 'stacked_bar' | 'stacked_bar_100' | 'pie' | 'scatter' | 'heatmap'
  | 'treemap' | 'radar' | 'funnel' | 'gauge' | 'kpi' | 'table';

export interface ChartRecommendation {
  type: ChartType;
  /** Colonnes dans l'ordre d'affichage : axe, série, puis mesures. */
  columns: string[];
  reason: string;
}

type Row = Record<string, unknown>;

const MAX_SLICES = 5;
const MIN_SLICE = 0.03; // en dessous, une part de disque est illisible
const MAX_SERIES = 7;
const MAX_GROUPED = 4;
const MAX_BARS = 40;
const MAX_AXES = 12; // branches d'un radar, étapes d'un entonnoir
const MAX_OUTLINES = 4; // au-delà, les contours d'un radar se recouvrent

const plain = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();
const isEmpty = (value: unknown) => value === null || value === undefined || value === '';

const DATE_VALUE = /^\d{4}-\d{2}(-\d{2})?([T ].*)?$/;
const DATE_NAME = /^(annee|an|year|yr|trimestre|quarter|mois|month|semaine|week|jour|day|date|periode|period)\b|\b(date|year|annee|month|mois|period|periode)$/;
const DURATION_NAME = /\b(duree|delai|nombre|nb|moyen|moyenne|avg|average|total|sum|somme|count|anciennete|age|duration|delay|temps)\b/;
const CODE_NAME = /\b(id|sk|cle|key|code|postal|zip|numero|ref|reference|telephone|phone)$/;
const NOT_ADDITIVE = /\b(avg|moyen|moyenne|moyens|average|mean|median|mediane|taux|rate|ratio|pourcentage|pourcent|percent|pct|min|max|prix|price|score|note|age|temperature|distinct)\b|%/;

function roles(columns: string[], rows: Row[]) {
  const time: string[] = [];
  const dims: string[] = [];
  const measures: string[] = [];
  for (const column of columns) {
    const name = plain(column);
    const values = rows.map((row) => row[column]).filter((value) => !isEmpty(value));
    const numeric = values.length > 0 && values.every((value) => typeof value !== 'boolean' && Number.isFinite(Number(value)));
    const dated = values.length > 0 && values.every((value) => value instanceof Date || DATE_VALUE.test(String(value)));
    if (dated || (DATE_NAME.test(name) && !(numeric && DURATION_NAME.test(name)))) time.push(column);
    else if (numeric && !CODE_NAME.test(name)) measures.push(column);
    else dims.push(column);
  }
  return { time, dims, measures };
}

/**
 * « magasin » = 1, 2, 3… est une dimension malgré ses chiffres : tant que les autres colonnes n'identifient pas chaque
 * ligne, la colonne d'entiers qui les distingue (d'abord celle que la question cite, surtout après « par ») sort des mesures.
 */
function promoteNumericKey({ time, dims, measures }: ReturnType<typeof roles>, question: string, rows: Row[]) {
  const unique = (columns: string[]) => new Set(rows.map((row) => JSON.stringify(columns.map((column) => row[column])))).size === rows.length;
  if (measures.length < 2 || unique([...time, ...dims])) return;
  const text = ` ${comparable(question)} `;
  const cited = (column: string) => {
    const name = ` ${comparable(column)} `;
    return Number(text.includes(name)) + Number(/ (par|by|per|selon)$/.test(text.split(name)[0]) && text.includes(name));
  };
  const key = [...measures]
    .sort((a, b) => cited(b) - cited(a))
    .find((column) => rows.every((row) => !isEmpty(row[column]) && Number.isInteger(Number(row[column]))) && unique([...time, ...dims, column]));
  if (!key) return;
  measures.splice(measures.indexOf(key), 1);
  dims.push(key);
}

const PERCENT = /\b(taux|rate|pourcentage|pourcent|percent|pct)\b|%/;
const TARGET = /\b(objectifs?|cible|target|goal|budget|quota|capacite|capacity)\b/;

const CHANGE = /\b(variations?|variances?|croissance|evolution|progression|growth)\b/;

/** Même règle que l'écran (lib/chart.ts) : un pourcentage, une valeur et son objectif, ou une variation. Sans maximum connu, pas de jauge. */
function gaugeReading(measures: string[], row: Row): { percent: number; signed: boolean } | null {
  const named = (pattern: RegExp) => measures.filter((column) => pattern.test(plain(column)));
  const value = (column: string) => Number(row[column]);
  const changes = named(CHANGE);
  if (changes.length === 1) {
    const change = value(changes[0]);
    const others = measures.filter((column) => column !== changes[0]).map(value);
    if (others.length === 2) {
      // Les deux valeurs disent si la variation est un taux (20 ou 0,2) ou un simple écart.
      const [a, b] = others;
      const rates = [(100 * (a - b)) / b, (100 * (b - a)) / a];
      const percent = [100 * change, change].find((candidate) => rates.some((rate) => Math.abs(rate - candidate) <= 0.5));
      return percent === undefined ? null : { percent, signed: true };
    }
    return !others.length && named(PERCENT).length && (change === 0 || Math.abs(change) > 1) ? { percent: change, signed: true } : null;
  }
  const targets = named(TARGET);
  if (measures.length === 2 && targets.length === 1) {
    const target = value(targets[0]);
    const reached = value(measures.find((column) => column !== targets[0])!);
    return target > 0 && reached >= 0 ? { percent: (100 * reached) / target, signed: false } : null;
  }
  const ratios = named(/\bratio\b/);
  if (measures.length === 1 && ratios.length) {
    const ratio = value(ratios[0]);
    return ratio >= 0 && ratio <= 1 ? { percent: 100 * ratio, signed: false } : null;
  }
  const rates = named(PERCENT);
  if (rates.length !== 1) return null;
  const rate = value(rates[0]);
  // « taux = 0,8 » peut vouloir dire 0,8 % ou 80 % : on ne devine pas.
  return rate === 0 || (rate > 1 && rate <= 100) ? { percent: rate, signed: false } : null;
}

function requestedType(question: string): ChartType | undefined {
  const q = plain(question);
  if (/\b(empile\w*|stacked)\b/.test(q)) return /100 ?%|\bnormalis/.test(q) ? 'stacked_bar_100' : 'stacked_bar';
  if (/\b(camembert|donut|doughnut|pie|circulaire|secteurs?)\b/.test(q)) return 'pie';
  if (/\b(nuage de points|scatter)\b/.test(q)) return 'scatter';
  if (/\b(carte de chaleur|heatmap)\b/.test(q)) return 'heatmap';
  if (/\b(treemap|tree map|carte proportionnelle)\b/.test(q)) return 'treemap';
  if (/\b((en|graphique|diagramme) radar|radar chart|toile d araignee)\b/.test(q)) return 'radar'; // « nombre de radars » reste une mesure
  if (/\b(entonnoir|funnel)\b/.test(q)) return 'funnel';
  if (/\b(jauge|gauge)\b/.test(q)) return 'gauge';
  if (/\b(barres groupees|cote a cote|grouped)\b/.test(q)) return 'grouped_bar';
  if (/\b(graphique en aires?|courbe d aires?|area chart)\b/.test(q)) return 'area';
  if (/\b(courbes?|line chart)\b/.test(q)) return 'line';
  if (/\b(barres?|histogramme|bar chart)\b/.test(q)) return 'bar';
  if (/\b(sous forme de tableau|en tableau|dans un tableau|as a table)\b/.test(q)) return 'table';
  return undefined;
}

export function recommendChart(question: string, columns: string[], rows: Row[]): ChartRecommendation {
  const as = (type: ChartType, reason: string, ordered: string[] = columns): ChartRecommendation => ({ type, reason, columns: ordered });
  if (!rows.length || !columns.length) return as('table', 'Aucune ligne à représenter.');

  const found = roles(columns, rows);
  const asked = requestedType(question);
  const q = plain(question);
  const relation = asked === 'scatter' || /\b(correlation|relation|lien|en fonction|impact|influence)\b/.test(q);
  if (!relation) promoteNumericKey(found, question, rows);
  const { time, dims, measures } = found;
  if (!measures.length) return as('table', 'Aucune valeur numérique : un tableau se lit mieux qu’un graphique.');
  if (asked === 'table') return as('table', 'Tableau demandé.');

  const distinct = (column: string) => new Set(rows.map((row) => String(row[column] ?? ''))).size;
  const values = (column: string) => rows.map((row) => Number(row[column] ?? 0));
  const additive = (column: string) => !NOT_ADDITIVE.test(plain(column)) && values(column).every((value) => value >= 0);
  const peak = (column: string) => Math.max(...values(column).map(Math.abs));
  const peaks = measures.map(peak);
  const sameScale = Math.max(...peaks) <= 10 * Math.max(Math.min(...peaks), Number.MIN_VALUE);
  const composition = /\b(repartition|ventilation|proportion|parts?|share|contribution|composition|breakdown|poids)\b/.test(q);
  const measure = measures[0];

  if (asked === 'gauge' && rows.length === 1 && dims.length + Number(time.length > 0) <= 2 && gaugeReading(measures, rows[0])) {
    return as('gauge', 'Jauge demandée : position par rapport à 100 %, à l’objectif ou à zéro.');
  }
  // Un radar relie toutes ses branches : aucune case ne peut manquer, et les critères partagent une échelle.
  const positive = measures.every((column) => rows.every((row) => !isEmpty(row[column]) && Number(row[column]) >= 0));
  const outlines = dims.length === 2 ? distinct(dims[1]) : measures.length > 2 ? distinct(dims[0] ?? '') : measures.length;
  const axes = dims.length === 1 && measures.length > 2 ? measures.length : distinct(dims[0] ?? '');
  const radar = asked === 'radar' && !time.length && positive && sameScale && axes >= 3 && axes <= MAX_AXES && outlines <= MAX_OUTLINES
    && (dims.length === 1 || (dims.length === 2 && measures.length === 1 && rows.length === axes * outlines));
  if (radar) return as('radar', 'Radar demandé : le profil se lit à la forme du contour.', [...dims, ...measures]);

  if (rows.length === 1 && dims.length + Number(time.length > 0) <= 2) return as('kpi', 'Une seule ligne de valeurs : des chiffres clés suffisent.');
  if (!time.length && !dims.length) {
    if (measures.length === 2) return as('scatter', 'Deux mesures sans dimension : leur relation se lit en nuage de points.');
    return as('table', 'Valeurs sans dimension : tableau.');
  }

  // Temps : la position horizontale porte l'ordre, la ligne porte la continuité.
  if (time.length) {
    if (dims.length > 1) return as('table', 'Plus de deux axes d’analyse : un graphique mélangerait les groupes.');
    const periods = new Set(rows.map((row) => time.map((column) => String(row[column] ?? '')).join('|'))).size;
    if (dims.length === 1) {
      const ordered = [...time, dims[0], ...measures];
      if (measures.length > 1) return as('table', 'Temps, catégorie et plusieurs mesures : tableau.', ordered);
      const series = distinct(dims[0]);
      if (asked === 'heatmap' || (series > 2 * MAX_SERIES && periods > 2)) {
        return as('heatmap', `${series} catégories dans le temps : trop de courbes se croiseraient, l’intensité de couleur reste lisible.`, ordered);
      }
      if (additive(measure) && (asked === 'stacked_bar' || asked === 'stacked_bar_100')) return as(asked, 'Empilement demandé : total par période et part de chaque catégorie.', ordered);
      if (additive(measure) && periods > 2 && (asked === 'area' || (composition && !asked && series <= MAX_SERIES))) {
        return as('area', 'Répartition dans le temps : des aires empilées montrent le total et la part de chaque catégorie.', ordered);
      }
      if (periods > 2 && asked !== 'bar' && asked !== 'grouped_bar') return as('line', 'Évolution par catégorie : une courbe par catégorie, sur le même axe de temps.', ordered);
      return as('grouped_bar', 'Peu de périodes : des barres côte à côte se comparent directement.', ordered);
    }
    const ordered = [...time, ...measures];
    if (measures.length > 1 && !sameScale) return as('table', 'Mesures d’échelles très différentes : un axe commun écraserait la plus petite.', ordered);
    if (periods < 3) return as(measures.length > 1 ? 'grouped_bar' : 'bar', 'Moins de trois périodes : une courbe suggérerait une tendance non établie.', ordered);
    if (asked === 'bar') return as(measures.length > 1 ? 'grouped_bar' : 'bar', 'Barres demandées, dans l’ordre chronologique.', ordered);
    if (asked === 'area' && measures.length === 1) return as('area', 'Aire demandée.', ordered);
    return as('line', 'Évolution dans le temps : une courbe montre la tendance.', ordered);
  }

  if (dims.length > 2) return as('table', 'Plus de deux dimensions : un graphique mélangerait les groupes.');

  if (dims.length === 2) {
    if (measures.length > 1) return as('table', 'Deux dimensions et plusieurs mesures : tableau.');
    // Axe = première dimension citée ; série = seconde. Sans indice, l'ordre du SQL ; la série doit rester distinguable.
    const text = ` ${comparable(question)} `;
    const position = (column: string) => text.indexOf(` ${comparable(column)} `);
    let [axis, series] = dims;
    if (position(axis) >= 0 && position(series) >= 0) {
      if (position(series) < position(axis)) [axis, series] = [series, axis];
    } else if (distinct(series) > MAX_SERIES && distinct(axis) < distinct(series)) [axis, series] = [series, axis];
    const ordered = [axis, series, measure];
    const seriesCount = distinct(series);
    if (asked === 'treemap' && additive(measure)) return as('treemap', 'Treemap demandé : surface = valeur, couleur = groupe.', ordered);
    if (asked === 'heatmap') return as('heatmap', 'Carte de chaleur demandée.', ordered);
    if (seriesCount > 2 * MAX_SERIES || (seriesCount > MAX_SERIES && asked !== 'stacked_bar' && asked !== 'stacked_bar_100')) {
      return as('heatmap', `${distinct(axis)} × ${seriesCount} combinaisons : l’œil ne distingue pas autant de couleurs, l’intensité reste lisible.`, ordered);
    }
    if (!additive(measure)) return as('grouped_bar', 'Une moyenne, un taux ou une valeur négative ne s’additionne pas : barres côte à côte plutôt qu’empilées.', ordered);
    if (asked === 'stacked_bar' || asked === 'stacked_bar_100') return as(asked, 'Empilement demandé : longueur = total, couleur = composition.', ordered);
    if (asked === 'grouped_bar' || (!composition && seriesCount <= MAX_GROUPED)) {
      return as('grouped_bar', 'Comparaison entre deux dimensions : des barres côte à côte partagent la même base.', ordered);
    }
    return as('stacked_bar', 'Répartition selon deux dimensions : longueur = total, couleur = composition.', ordered);
  }

  // Une dimension
  const count = distinct(dims[0]);
  const ordered = [dims[0], ...measures];
  if (measures.length > 1) {
    if (measures.length === 2 && ((relation && rows.length >= 5) || rows.length > 20)) {
      return as('scatter', 'Relation entre deux mesures : chaque élément est un point.', ordered);
    }
    if (sameScale && measures.length <= MAX_GROUPED && count <= 15) return as('grouped_bar', 'Plusieurs mesures comparables pour chaque élément.', ordered);
    return as('table', 'Mesures d’échelles différentes ou trop nombreuses : un axe commun fausserait la comparaison.', ordered);
  }
  const total = values(measure).reduce((sum, value) => sum + value, 0);
  const whole = additive(measure) && total > 0 && count === rows.length && count > 1;
  if (whole && asked === 'pie' && count <= 2 * MAX_SLICES) return as('pie', 'Secteurs demandés : parts d’un total.', ordered);
  if (whole && !asked && composition && count <= MAX_SLICES && Math.min(...values(measure)) / total >= MIN_SLICE) {
    return as('pie', `${count} parts d’un même total, toutes lisibles.`, ordered);
  }
  if (whole && asked === 'treemap') return as('treemap', 'Treemap demandé : la surface donne la part de chaque catégorie.', ordered);
  if (whole && asked === 'funnel' && count <= MAX_AXES) return as('funnel', 'Entonnoir demandé : chaque étape se compare à la précédente.', ordered);
  if (count > MAX_BARS) return as('table', `${count} catégories : au-delà de ${MAX_BARS} barres, le tableau est plus lisible.`, ordered);
  return as('bar', composition ? 'Répartition avec de petites parts ou plus de cinq catégories : les longueurs se comparent mieux que les angles.' : 'Comparaison de catégories : la longueur des barres se compare d’un coup d’œil.', ordered);
}
