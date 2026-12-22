/** Mise en forme d'un résultat SQL pour l'affichage. Contrat du serveur : colonnes dans l'ordre axe, série, mesures. */
export type ChartType =
  | 'line' | 'area' | 'bar' | 'grouped_bar' | 'stacked_bar' | 'stacked_bar_100' | 'pie' | 'scatter' | 'heatmap'
  | 'treemap' | 'radar' | 'funnel' | 'gauge' | 'kpi' | 'table';

type Cell = string | number | null;
export type Row = Record<string, Cell>;

export interface ChartSeries {
  name: string;
  data: Array<number | null>;
  other?: boolean;
}

export interface ShapedChart {
  kind: ChartType;
  categories: string[];
  /** Valeurs brutes des colonnes de temps de chaque catégorie, pour le détail année → trimestre → mois. */
  keys: string[][];
  series: ChartSeries[];
  forecast: boolean[];
  temporal: boolean;
  points: Array<{ x: number; y: number; label: string }>;
  xTitle: string;
  yTitle: string;
  kpis: Array<{ label: string; value: number }>;
  /** Jauge : position en %, au-delà de 100 si l'objectif est dépassé. */
  percent: number | null;
  /** Variation : la jauge part de zéro, au centre, vers la gauche ou la droite. */
  signed: boolean;
}

export const chartTypes: Array<{ value: ChartType; title: string; icon: string }> = [
  { value: 'bar', title: 'Barres', icon: 'mdi-chart-bar' },
  { value: 'grouped_bar', title: 'Barres groupées', icon: 'mdi-chart-bar-grouped' },
  { value: 'stacked_bar', title: 'Barres empilées', icon: 'mdi-chart-bar-stacked' },
  { value: 'stacked_bar_100', title: 'Barres empilées à 100 %', icon: 'mdi-chart-bar-stacked-100' },
  { value: 'line', title: 'Courbe', icon: 'mdi-chart-line' },
  { value: 'area', title: 'Aires empilées', icon: 'mdi-chart-areaspline' },
  { value: 'pie', title: 'Anneau', icon: 'mdi-chart-donut' },
  { value: 'scatter', title: 'Nuage de points', icon: 'mdi-chart-scatter-plot' },
  { value: 'heatmap', title: 'Carte de chaleur', icon: 'mdi-grid' },
  { value: 'treemap', title: 'Treemap', icon: 'mdi-chart-tree' },
  { value: 'radar', title: 'Radar', icon: 'mdi-radar' },
  { value: 'funnel', title: 'Entonnoir', icon: 'mdi-filter-variant' },
  { value: 'gauge', title: 'Jauge', icon: 'mdi-gauge' },
  { value: 'kpi', title: 'Chiffres clés', icon: 'mdi-counter' },
  { value: 'table', title: 'Tableau', icon: 'mdi-table' }
];

export const chartTypeTitle = (type?: string) => chartTypes.find((item) => item.value === type)?.title ?? 'Tableau';

/** Ordre choisi pour rester distinguable en cas de daltonisme (vérifié par script, thèmes clair et sombre). */
export const PALETTE = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef']
};
export const HEAT_RAMP = {
  light: ['#e3eefb', '#b5d2f5', '#7fb1ed', '#4a90e4', '#1f6cc4', '#124a8a'],
  dark: ['#16263a', '#1b3a5f', '#205089', '#2a6bb8', '#4a9af0', '#a3cdf9']
};
export const OTHER_COLOR = '#94a3b8';

/** Clé de la couleur unique d'un graphique qui n'a qu'une série. */
export const MAIN_COLOR = '*';

/** Ce que l'on peut colorer : chaque série ou chaque part, par son nom, pour que la couleur la suive si les données changent. */
export function colorKeys({ kind, categories, series }: ShapedChart): string[] {
  if (kind === 'table' || kind === 'kpi') return [];
  if (kind === 'pie') return categories;
  if (['heatmap', 'gauge', 'funnel', 'scatter'].includes(kind) || series.length < 2) return [MAIN_COLOR];
  return series.filter((item) => !item.other).map((item) => item.name);
}

/** Couleur choisie, sinon celle d'origine. La configuration d'un widget est modifiable à la main : elle est vérifiée. */
export const colorOf = (colors: Record<string, unknown> | undefined, name: string, fallback: string) => {
  const color = colors?.[name];
  return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : fallback;
};

const MAX_SERIES = 7;
const MAX_CATEGORIES = 24;
const MAX_AXES = 12; // branches d'un radar, étapes d'un entonnoir
const MAX_OUTLINES = 4; // au-delà, les contours d'un radar se recouvrent
const PERCENT = /\b(taux|rate|pourcentage|pourcent|percent|pct)\b|%/;
const TARGET = /\b(objectifs?|cible|target|goal|budget|quota|capacite|capacity)\b/;
const CHANGE = /\b(variations?|variances?|croissance|evolution|progression|growth)\b/;
const MONTHS = ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'];
const MONTH_NAMES = [/^jan/, /^fe[vb]/, /^mar/, /^a[vp]r/, /^ma[iy]/, /^juin|^jun/, /^juil|^jul/, /^ao|^aug/, /^sep/, /^oct/, /^nov/, /^dec/];
const NOT_ADDITIVE = /\b(avg|moyen|moyenne|moyens|average|mean|median|mediane|taux|rate|ratio|pourcentage|pourcent|percent|pct|min|max|prix|price|score|note|age|temperature|distinct)\b|%/;

const plain = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const key = (column: string) => plain(column).replace(/[^a-z0-9]/g, '');
const isEmpty = (value: unknown) => value === null || value === undefined || value === '';
/** Une case vide (null, ou '' dans un widget enregistré) garde une étiquette lisible. */
const nameOf = (value: unknown) => (isEmpty(value) ? 'N/A' : String(value));
const isNumeric = (value: unknown) => !isEmpty(value) && Number.isFinite(Number(value));

export function timeRole(column: string): 'year' | 'quarter' | 'month' | 'other' | undefined {
  const name = key(column);
  if (['year', 'annee', 'an', 'fiscalyear', 'anneefiscale'].includes(name)) return 'year';
  if (['quarter', 'trimestre', 'qtr', 'fiscalquarter', 'trimestrefiscal'].includes(name)) return 'quarter';
  if (['month', 'mois', 'monthname', 'nommois', 'monthnumber', 'numerodumois'].includes(name)) return 'month';
  if (['period', 'periode', 'semaine', 'week', 'jour', 'day'].includes(name) || /^(date|datetime|timestamp)|(date|datetime|timestamp)$/.test(name)) return 'other';
  return undefined;
}

const words = (column: string) => plain(column).replace(/[^a-z0-9%]+/g, ' ');

/** La question demande le détail par mois : le graphique s'ouvre sur tous les mois plutôt que sur les années. */
export const asksMonthly = (question?: string) => /\b(mois|mensuel(le)?s?|monthly|months?)\b/.test(plain(question));

export const isAdditive = (column: string) => !NOT_ADDITIVE.test(words(column));

const monthIndex = (value: unknown) => {
  const number = Number(value);
  if (Number.isInteger(number) && number >= 1 && number <= 12) return number;
  return MONTH_NAMES.findIndex((pattern) => pattern.test(plain(value))) + 1;
};

const timeRank = (column: string, value: Cell): number => {
  if (timeRole(column) === 'month') {
    const month = monthIndex(value);
    if (month) return month;
  }
  const text = String(value ?? '');
  if (isNumeric(value)) return Number(value);
  if (/^\d{4}-\d{2}/.test(text)) return Date.parse(text.length === 7 ? `${text}-01` : text);
  return Number(text.match(/\d+/)?.[0] ?? NaN);
};

const timeLabel = (columns: string[], row: Row) =>
  [...columns]
    .sort((a, b) => Number(timeRole(a) === 'year') - Number(timeRole(b) === 'year'))
    .map((column) => {
      const value = row[column];
      if (timeRole(column) === 'month' && monthIndex(value) && !/^\d{4}/.test(String(value))) return MONTHS[monthIndex(value) - 1];
      if (timeRole(column) === 'quarter' && /^[QT]?\d$/i.test(String(value))) return `T${String(value).slice(-1)}`;
      return String(value ?? 'N/A').replace(/^(\d{4}-\d{2}-\d{2})T00:00.*$/, '$1');
    })
    .join(' ');

/** Colonne ajoutée par la prévision statistique ; une colonne métier « type » reste une dimension. */
const forecastMarker = (columns: string[], rows: Row[]) =>
  columns.find((column) => key(column) === 'type' && rows.every((row) => /^(historique|prevision)$/.test(plain(row[column]))));

function measuresOf(columns: string[], rows: Row[], wanted: ChartType) {
  const candidates = columns.filter((column) => {
    const values = rows.map((row) => row[column]).filter((value) => !isEmpty(value));
    return !timeRole(column) && values.length > 0 && values.every(isNumeric);
  });
  if (wanted === 'kpi' || wanted === 'scatter') return candidates;
  const named = candidates.filter((column) => !/(^|[^a-z])(id|sk|code|cle|zip|ref)$/i.test(column));
  // Même règle que le serveur : si les autres colonnes n'identifient pas chaque ligne, la première colonne d'entiers qui
  // les distingue est une dimension. Toutes les colonnes de temps comptent, même celles que le détail par période masque.
  if (named.length > 1 && named.length < columns.length) {
    const others = Object.keys(rows[0]).filter((column) => !named.includes(column));
    const unique = (cols: string[]) => new Set(rows.map((row) => JSON.stringify(cols.map((column) => row[column])))).size === rows.length;
    const numericKey = unique(others)
      ? undefined
      : named.find((column) => rows.every((row) => !isEmpty(row[column]) && Number.isInteger(Number(row[column]))) && unique([...others, column]));
    if (numericKey) return named.filter((column) => column !== numericKey);
  }
  // La première colonne sert d'axe quand aucune autre ne peut le faire (tranches numériques, numéros).
  return named.length === columns.length ? named.slice(1) : named;
}

function resolveKind(wanted: ChartType, dims: number, time: number, measures: number, rows: number): ChartType {
  if (wanted === 'table' || !measures || !rows) return 'table';
  if (wanted === 'kpi') return rows === 1 ? 'kpi' : resolveKind('bar', dims, time, measures, rows);
  if (wanted === 'scatter' && measures >= 2) return 'scatter';
  if (!dims && !time) return rows === 1 ? 'kpi' : 'table';
  if (dims + Number(time > 0) > 2) return 'table';
  if (!time && (wanted === 'radar' || wanted === 'treemap') && (measures === 1 || (wanted === 'radar' && dims === 1))) return wanted;
  const drawn = ['scatter', 'radar', 'treemap'].includes(wanted) || (wanted === 'funnel' && (time || dims > 1)) ? 'bar' : wanted;
  if (measures > 1) return dims + Number(time > 0) > 1 ? 'table' : drawn === 'line' && time ? 'line' : 'grouped_bar';
  if (dims + Number(time > 0) === 2) {
    if ((drawn === 'line' || drawn === 'area') && !time) return drawn === 'line' ? 'grouped_bar' : 'stacked_bar';
    if (drawn === 'bar') return 'grouped_bar';
    return drawn === 'pie' ? 'stacked_bar' : drawn;
  }
  return ['line', 'area', 'pie', 'funnel'].includes(drawn) ? drawn : 'bar';
}

/** Même règle que le serveur : un pourcentage, une valeur et son objectif, ou une variation. Sans maximum connu, pas de jauge. */
function gaugeReading(measures: string[], row: Row): { percent: number; signed: boolean } | null {
  const named = (pattern: RegExp) => measures.filter((column) => pattern.test(words(column)));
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

/** Treemap, entonnoir et radar trompent si les données ne s'y prêtent pas : zéro inventé, valeur négative, moyennes additionnées. */
function drawable({ kind, categories, series }: ShapedChart, measures: string[], rows: Row[]): boolean {
  if (!['treemap', 'funnel', 'radar'].includes(kind)) return true;
  const values = series.flatMap((item) => item.data);
  if (values.some((value) => value !== null && value < 0) || !values.some(Boolean)) return false;
  if (kind === 'treemap') return isAdditive(measures[0]) && categories.length > 1;
  if (values.includes(null) || categories.length > MAX_AXES) return false;
  if (kind === 'funnel') return isAdditive(measures[0]) && categories.length > 1;
  const peaks = measures.map((column) => Math.max(...rows.map((row) => Number(row[column]))));
  return categories.length > 2 && series.length <= MAX_OUTLINES && (peaks.length === 1 || Math.max(...peaks) <= 10 * Math.min(...peaks));
}

/** Le type demandé peut-il dessiner ce résultat ? Des barres simples deviennent groupées sans changer de lecture. */
export function chartFits(columns: string[], rows: Row[], wanted: ChartType): boolean {
  const { kind } = shapeChart(columns, rows, wanted);
  return kind === wanted || (wanted === 'bar' && kind === 'grouped_bar');
}

export function shapeChart(allColumns: string[], rows: Row[], wanted: ChartType): ShapedChart {
  const marker = forecastMarker(allColumns, rows);
  const columns = allColumns.filter((column) => column !== marker);
  const shaped: ShapedChart = {
    kind: 'table', categories: [], keys: [], series: [], forecast: [], temporal: false, points: [], xTitle: '', yTitle: '', kpis: [], percent: null, signed: false
  };
  if (wanted === 'gauge') {
    const chart = shapeChart(allColumns, rows, rows.length === 1 ? 'kpi' : 'bar');
    const reading = chart.kind === 'kpi' ? gaugeReading(measuresOf(columns, rows, 'kpi'), rows[0]) : null;
    return reading ? { ...chart, ...reading, kind: 'gauge' } : chart;
  }
  const measures = measuresOf(columns, rows, wanted);
  const time = columns.filter((column) => timeRole(column));
  const dims = columns.filter((column) => !measures.includes(column) && !time.includes(column));
  shaped.kind = resolveKind(wanted, dims.length, time.length, measures.length, rows.length);
  if (shaped.kind === 'table') return shaped;

  if (shaped.kind === 'kpi') {
    const context = [...dims, ...time].map((column) => String(rows[0][column] ?? '')).filter(Boolean).join(' · ');
    shaped.kpis = measures.map((name) => ({ label: context ? `${name} — ${context}` : name, value: Number(rows[0][name]) }));
    return shaped;
  }
  if (shaped.kind === 'scatter') {
    const [x, y] = measures;
    const names = [...dims, ...time];
    shaped.points = rows
      .filter((row) => isNumeric(row[x]) && isNumeric(row[y]))
      .map((row) => ({ x: Number(row[x]), y: Number(row[y]), label: names.map((name) => String(row[name] ?? 'N/A')).join(' · ') }));
    return { ...shaped, xTitle: x, yTitle: y };
  }

  shaped.temporal = time.length > 0;
  shaped.yTitle = measures.length === 1 ? measures[0] : '';
  const axis = shaped.temporal ? time : [dims[0]];
  shaped.xTitle = axis.join(' / ');
  const seriesColumn = shaped.temporal ? dims[0] : dims[1];

  const groups = new Map<string, { label: string; key: string[]; ranks: number[]; total: number; forecast: boolean }>();
  const cells = new Map<string, number>();
  const seriesTotals = new Map<string, number>();
  for (const row of rows) {
    const label = shaped.temporal ? timeLabel(time, row) : nameOf(row[axis[0]]);
    const group = groups.get(label) ?? {
      label,
      key: axis.map((column) => String(row[column] ?? '')),
      ranks: time.map((column) => timeRank(column, row[column])),
      total: 0,
      forecast: /pr[ée]vision/i.test(`${label} ${marker ? row[marker] : ''}`)
    };
    groups.set(label, group);
    for (const measure of measures) {
      if (isEmpty(row[measure])) continue;
      const name = seriesColumn ? nameOf(row[seriesColumn]) : measure;
      const value = Number(row[measure]);
      const cell = JSON.stringify([label, name]);
      cells.set(cell, (cells.get(cell) ?? 0) + value);
      seriesTotals.set(name, (seriesTotals.get(name) ?? 0) + value);
      group.total += value;
    }
  }

  let ordered = [...groups.values()];
  if (shaped.temporal) {
    // L'année pèse plus que le trimestre, puis le mois, quel que soit l'ordre des colonnes SQL.
    const weight = { year: 0, quarter: 1, month: 2, other: 3 };
    const order = time.map((_, index) => index).sort((a, b) => weight[timeRole(time[a])!] - weight[timeRole(time[b])!]);
    ordered.sort((a, b) => {
      for (const index of order) {
        const difference = a.ranks[index] - b.ranks[index];
        if (difference) return difference;
      }
      return 0;
    });
  } else if (!ordered.every((group) => /^\W*\d/.test(group.label))) {
    ordered.sort((a, b) => b.total - a.total);
  }

  const additive = measures.length === 1 && isAdditive(measures[0]);
  let names = [...seriesTotals.keys()];
  if (seriesColumn) names.sort((a, b) => seriesTotals.get(b)! - seriesTotals.get(a)!);
  // Une valeur absente reste absente : on ne regroupe que des valeurs qui s'additionnent.
  const foldSeries = additive && Boolean(seriesColumn) && shaped.kind !== 'heatmap' && names.length > MAX_SERIES;
  const hiddenNames = foldSeries ? names.slice(MAX_SERIES) : [];
  if (foldSeries) names = names.slice(0, MAX_SERIES);
  const foldGroups = additive && !shaped.temporal && ordered.length > MAX_CATEGORIES + 1 && (Boolean(seriesColumn) || shaped.kind === 'treemap');
  const hiddenGroups = foldGroups ? ordered.slice(MAX_CATEGORIES) : [];
  if (foldGroups) ordered = ordered.slice(0, MAX_CATEGORIES);

  const buckets = ordered.map((group) => [group.label]);
  if (hiddenGroups.length) buckets.push(hiddenGroups.map((group) => group.label));
  const sum = (labels: string[], members: string[]) => {
    const values = labels.flatMap((label) => members.map((name) => cells.get(JSON.stringify([label, name])))).filter((value) => value !== undefined);
    return values.length ? values.reduce((total, value) => total + value, 0) : null;
  };

  shaped.categories = ordered.map((group) => group.label);
  // Des dates toutes au 1er janvier sont des années : on affiche « 2024 », pas « 2024-01-01 ».
  if (shaped.temporal && shaped.categories.every((label) => /^\d{4}-01-01$/.test(label))) shaped.categories = shaped.categories.map((label) => label.slice(0, 4));
  if (hiddenGroups.length) shaped.categories.push('Autres catégories');
  shaped.keys = ordered.map((group) => group.key);
  shaped.forecast = ordered.map((group) => group.forecast);
  shaped.series = names.map((name) => ({ name, data: buckets.map((labels) => sum(labels, [name])) }));
  if (hiddenNames.length) shaped.series.push({ name: 'Autres', data: buckets.map((labels) => sum(labels, hiddenNames)), other: true });
  if (shaped.kind === 'radar' && measures.length > 2) {
    // Profil sur plusieurs critères : une branche par mesure, un contour par élément.
    const { categories, series } = shaped;
    shaped.series = categories.map((name, index) => ({ name, data: series.map((item) => item.data[index]) }));
    shaped.categories = measures;
  }
  return drawable(shaped, measures, rows) ? shaped : shapeChart(allColumns, rows, 'bar');
}
