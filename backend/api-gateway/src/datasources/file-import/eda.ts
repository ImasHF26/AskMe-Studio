/**
 * Analyse exploratoire (EDA) des fichiers plats importés : un CSV / XLSX n'a ni contraintes ni schéma,
 * l'EDA en tire un jeu de données propre et un rôle par colonne (dimension, mesure, date…).
 * Logique pure, sans accès disque ni base : testée par test/file-eda.spec.ts.
 *
 * - Analyse (1re lecture) : lignes de total écartées, valeurs manquantes comptées, libellés harmonisés,
 *   bornes des valeurs aberrantes (IQR de Tukey), rôle des colonnes, dimension « tranche » si aucune n'existe.
 * - Chargement (2e lecture, `TableAudit`) : conversion, harmonisation, tranche, doublons et aberrations comptés.
 */
import { createHash } from 'node:crypto';
import { convertCell, displayValue, isEmptyCell, isMissingMarker, parseNumberText, type ImportColumnType } from './column-types';

export type EdaRole = 'dimension' | 'measure' | 'date' | 'identifier' | 'attribute';

export interface ColumnEdaProfile {
  /** Cellules vides ou marquées manquantes. */
  empty: number;
  /** Dont « N/A », « - », « #N/A »… lus comme vides. */
  missingMarkers: number;
  /** Valeurs distinctes après harmonisation (plafonné à DISTINCT_CAP). */
  distinct: number;
  distinctCapped: boolean;
  min?: number;
  max?: number;
  /** Mesures : en dehors de [bas ; haut], une valeur est aberrante (Q1 − 1,5 IQR ; Q3 + 1,5 IQR). */
  outlierBounds?: [number, number];
  /** Compté au chargement. */
  outliers?: number;
  /** Dimensions texte : variantes d'écriture ramenées au libellé le plus fréquent. */
  variants?: Array<{ to: string; from: string[] }>;
}

/** Colonne telle que l'EDA la voit (sous-ensemble d'ImportedColumn). */
export interface EdaColumn {
  name: string;
  originalName: string;
  type: ImportColumnType;
  example: string | null;
  role: EdaRole;
  profile: ColumnEdaProfile;
  /** Colonne produite par l'EDA, absente du fichier. */
  derivedFrom?: { column: string; kind: 'tranche'; edges: number[] };
}

export interface TableEda {
  totalRowsExcluded: number;
  duplicateRows?: number;
  derivedColumns: string[];
}

export interface EdaTable {
  sourceName: string;
  columns: EdaColumn[];
  eda: TableEda;
}

const DISTINCT_CAP = 1000;
const SPELLINGS_CAP = 8;
const SAMPLE_CAP = 20_000;
const MIN_VALUES_FOR_STATS = 20;

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const round = (n: number) => Math.round(n * 1e6) / 1e6;

// « Total », « TOTAL : », « Total général », « Grand total », « Sous-total Casablanca » ; pas « Total Maroc » ni « TotalEnergies ».
const TOTAL_CELL = /^(?:(?:sous[-\s]?total|subtotal)\b.*|(?:total|grand\s+total|total\s+g[ée]n[ée]ral|total\s+general)\s*:?)$/i;

/** Ligne de total ou de sous-total : sa première cellule non vide est un libellé de total. */
export function isTotalRow(cells: unknown[]): boolean {
  const first = cells.find((cell) => !isEmptyCell(cell));
  return typeof first === 'string' && TOTAL_CELL.test(first.trim());
}

/** Raison d'écarter une ligne de données, ou undefined pour la garder. */
export function rowExclusion(cells: unknown[]): 'empty' | 'total' | undefined {
  if (cells.every(isEmptyCell)) return 'empty';
  return isTotalRow(cells) ? 'total' : undefined;
}

/** Quantile par interpolation linéaire (méthode 7 de Hyndman et Fan, celle de NumPy et d'Excel). */
export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const edgeText = (n: number) => String(Math.round(n * 100) / 100);

/** Libellé de tranche, préfixé de son rang pour se trier dans l'ordre : « 1. ≤ 100 », « 2. 100 – 200 », « 4. > 300 ». */
export function trancheLabel(value: number | null | undefined, edges: number[]): string | null {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const i = edges.findIndex((edge) => value <= edge);
  if (i === 0) return `1. ≤ ${edgeText(edges[0])}`;
  if (i === -1) return `${edges.length + 1}. > ${edgeText(edges[edges.length - 1])}`;
  return `${i + 1}. ${edgeText(edges[i - 1])} – ${edgeText(edges[i])}`;
}

// Mots entiers (après repli en minuscules sans accents) : noms de colonnes de mesure, de temps et d'identifiant.
const MEASURE_WORDS = /(^|_)(montant|prix|cout|total|somme|quantite|qte|qty|nb|nombre|valeur|ca|chiffre|marge|poids|duree|taux|note|score|amount|price|cost|sales|revenue|quantity|count|volume|budget|salaire|remise|tva|tax|stock)(_|$)/;
const TIME_WORDS = /(^|_)(annee|an|year|mois|month|trimestre|quarter|semaine|week|jour|day)(_|$)/;
const ID_WORDS = /(^|_)(id|uuid|guid|ref|reference|matricule|numero|num|no)(_|$)/;

/** Suit une colonne pendant l'analyse : vides, valeurs distinctes, échantillon numérique. */
export class ColumnProfiler {
  empty = 0;
  missingMarkers = 0;
  filled = 0;
  private min?: number;
  private max?: number;
  /** clé repliée → écriture → occurrences. */
  private readonly keys = new Map<string, Map<string, number>>();
  private capped = false;
  private readonly sample: number[] = [];
  private numbersSeen = 0;
  private seed = 42;

  observe(value: unknown): void {
    if (isEmptyCell(value)) {
      this.empty += 1;
      if (isMissingMarker(value)) this.missingMarkers += 1;
      return;
    }
    this.filled += 1;
    const shown = displayValue(value);
    const key = fold(shown);
    const spellings = this.keys.get(key);
    if (spellings) {
      if (spellings.has(shown) || spellings.size < SPELLINGS_CAP) spellings.set(shown, (spellings.get(shown) || 0) + 1);
    } else if (this.keys.size < DISTINCT_CAP) {
      this.keys.set(key, new Map([[shown, 1]]));
    } else {
      this.capped = true;
    }

    const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(parseNumberText(value)?.value ?? NaN) : NaN;
    if (Number.isFinite(n)) this.addNumber(n);
  }

  /** Rôle, profil et exemple de la colonne une fois le fichier lu. */
  finish(name: string, type: ImportColumnType): { role: EdaRole; profile: ColumnEdaProfile; sorted: number[] } {
    const numeric = type === 'bigint' || type === 'numeric';
    const role = this.decideRole(name, type);
    const profile: ColumnEdaProfile = {
      empty: this.empty,
      missingMarkers: this.missingMarkers,
      distinct: this.keys.size,
      distinctCapped: this.capped
    };
    const sorted = numeric ? [...this.sample].sort((a, b) => a - b) : [];
    if (numeric && this.min !== undefined) {
      profile.min = this.min;
      profile.max = this.max;
    }
    if (role === 'measure' && sorted.length >= MIN_VALUES_FOR_STATS) {
      const q1 = quantile(sorted, 0.25);
      const q3 = quantile(sorted, 0.75);
      const iqr = q3 - q1;
      if (iqr > 0) profile.outlierBounds = [round(q1 - 1.5 * iqr), round(q3 + 1.5 * iqr)];
    }
    if (role === 'dimension' && type === 'text') {
      const variants = [...this.keys.values()]
        .filter((spellings) => spellings.size > 1)
        .map((spellings) => {
          // Le libellé le plus fréquent l'emporte ; à égalité, le premier rencontré.
          const [to] = [...spellings.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
          return { to, from: [...spellings.keys()].filter((s) => s !== to) };
        });
      if (variants.length) profile.variants = variants;
    }
    return { role, profile, sorted };
  }

  private decideRole(name: string, type: ImportColumnType): EdaRole {
    const n = fold(name);
    const unique = this.filled > 0 && !this.capped && this.keys.size === this.filled;
    if (!this.filled) return 'attribute';
    if (type === 'date' || type === 'timestamp') return 'date';
    if (type === 'boolean') return 'dimension';
    if (ID_WORDS.test(n) || (unique && this.filled >= MIN_VALUES_FOR_STATS && /(^|_)code(_|$)/.test(n))) return 'identifier';
    if (type === 'text') {
      if (this.capped) return 'attribute';
      return this.keys.size <= 50 || this.keys.size / this.filled <= 0.5 ? 'dimension' : 'attribute';
    }
    // Nombres.
    if (type === 'bigint' && TIME_WORDS.test(n) && !MEASURE_WORDS.test(n)) return 'date';
    if (
      type === 'bigint' &&
      !MEASURE_WORDS.test(n) &&
      this.filled >= MIN_VALUES_FOR_STATS &&
      this.keys.size <= 12 &&
      this.keys.size / this.filled <= 0.5
    ) {
      return 'dimension'; // code de catégorie (agence, niveau…) : le sommer n'aurait pas de sens
    }
    return 'measure';
  }

  /** Échantillon par réservoir (algorithme R), à graine fixe pour un résultat reproductible. */
  private addNumber(n: number) {
    this.min = this.min === undefined ? n : Math.min(this.min, n);
    this.max = this.max === undefined ? n : Math.max(this.max, n);
    this.numbersSeen += 1;
    if (this.sample.length < SAMPLE_CAP) {
      this.sample.push(n);
      return;
    }
    this.seed = (this.seed * 1103515245 + 12345) % 2147483648;
    const j = this.seed % this.numbersSeen;
    if (j < SAMPLE_CAP) this.sample[j] = n;
  }
}

/** Dimension « tranche » (quartiles) tirée d'une mesure, quand la table n'a aucune dimension. */
export function trancheEdges(sorted: number[]): number[] | undefined {
  if (sorted.length < MIN_VALUES_FOR_STATS) return undefined;
  const edges = [0.25, 0.5, 0.75].map((q) => Math.round(quantile(sorted, q) * 100) / 100);
  return edges[0] < edges[1] && edges[1] < edges[2] ? edges : undefined;
}

/** Préférence pour la tranche : une mesure au nom explicite (montant, prix…), sinon la première. */
export function preferredMeasure<T extends { name: string; role: EdaRole }>(columns: T[]): T | undefined {
  const measures = columns.filter((c) => c.role === 'measure');
  return measures.find((c) => MEASURE_WORDS.test(fold(c.name))) || measures[0];
}

/**
 * Chargement d'une table : prépare chaque ligne (conversion, harmonisation, tranche)
 * puis compte doublons et valeurs aberrantes. Complète `table` et renvoie les avertissements.
 */
export class TableAudit {
  private readonly harmonize: Array<Map<string, string> | undefined>;
  private readonly fileWidth: number;
  private readonly seen = new Set<string>();
  private duplicates = 0;
  private readonly outliers: number[];

  constructor(private readonly table: EdaTable) {
    this.fileWidth = table.columns.filter((c) => !c.derivedFrom).length;
    this.harmonize = table.columns.map((column) => {
      if (!column.profile.variants) return undefined;
      return new Map(column.profile.variants.flatMap(({ to, from }) => from.map((spelling) => [spelling, to] as [string, string])));
    });
    this.outliers = table.columns.map(() => 0);
  }

  prepare(cells: unknown[]): Array<string | boolean | null> {
    const row: Array<string | boolean | null> = [];
    this.table.columns.forEach((column, i) => {
      if (column.derivedFrom) {
        const source = this.table.columns.findIndex((c) => c.name === column.derivedFrom!.column);
        const value = row[source];
        row.push(trancheLabel(value === null || value === undefined ? null : Number(value), column.derivedFrom.edges));
        return;
      }
      const value = convertCell(i < this.fileWidth ? cells[i] : null, column.type);
      row.push(typeof value === 'string' ? this.harmonize[i]?.get(value) ?? value : value);
    });
    return row;
  }

  observe(row: Array<string | boolean | null>): void {
    // shortcut: empreinte de 12 caractères par ligne en mémoire (≈ 60 Mo pour 1 M de lignes) ; passer à un comptage SQL si la limite augmente.
    const key = createHash('md5').update(JSON.stringify(row)).digest('base64').slice(0, 12);
    if (this.seen.has(key)) this.duplicates += 1;
    else this.seen.add(key);
    this.table.columns.forEach((column, i) => {
      const bounds = column.profile.outlierBounds;
      if (!bounds || row[i] === null) return;
      const n = Number(row[i]);
      if (n < bounds[0] || n > bounds[1]) this.outliers[i] += 1;
    });
  }

  finish(): string[] {
    const warnings: string[] = [];
    const sheet = this.table.sourceName;
    this.table.eda.duplicateRows = this.duplicates;
    if (this.duplicates) {
      warnings.push(`« ${sheet} » : ${this.duplicates} ligne(s) en double, conservées : vérifiez s'il s'agit de vraies transactions.`);
    }
    this.table.columns.forEach((column, i) => {
      if (!column.profile.outlierBounds) return;
      column.profile.outliers = this.outliers[i];
      if (this.outliers[i]) {
        const [low, high] = column.profile.outlierBounds;
        warnings.push(
          `« ${sheet} » : ${this.outliers[i]} valeur(s) aberrante(s) dans « ${column.originalName} », hors de [${low} ; ${high}] (méthode IQR de Tukey), conservées.`
        );
      }
    });
    return warnings;
  }
}

/** Indications pour la couche sémantique, tirées du dernier rapport d'import d'une source de fichier. */
export interface EdaSemanticHints {
  /** « table.colonne » → rôle. */
  columns: Map<string, EdaRole>;
  /** Table avec au moins une mesure et une dimension : table de faits à plat. */
  factTables: Set<string>;
}

export function edaSemanticHints(report: { tables?: Array<{ name: string; columns: Array<{ name: string; role?: EdaRole }> }> } | undefined): EdaSemanticHints {
  const hints: EdaSemanticHints = { columns: new Map(), factTables: new Set() };
  for (const table of report?.tables || []) {
    const tableName = table.name.toLowerCase();
    for (const column of table.columns || []) {
      if (column.role) hints.columns.set(`${tableName}.${column.name.toLowerCase()}`, column.role);
    }
    const roles = new Set((table.columns || []).map((c) => c.role));
    if (roles.has('measure') && roles.has('dimension')) hints.factTables.add(tableName);
  }
  return hints;
}
