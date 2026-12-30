/**
 * Noms de colonnes et détection des types pour l'import de fichiers (optionCSV_XLSX.md §9.5 et §9.6).
 * Logique pure, sans accès disque ni base : testée par test/file-import.spec.ts.
 */

export type ImportColumnType = 'bigint' | 'numeric' | 'boolean' | 'date' | 'timestamp' | 'text';

const RESERVED = new Set(['select', 'from', 'where', 'group', 'order', 'by', 'table', 'user', 'limit', 'offset', 'date', 'year', 'month']);

/** « Chiffre d'affaires (DH) » → chiffre_d_affaires_dh ; identifiant PostgreSQL sûr et unique. */
export function toSqlIdentifier(label: string, taken: Set<string>, fallback: string): string {
  let id =
    String(label ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 55) || fallback;
  if (/^[0-9]/.test(id)) id = `c_${id}`;
  if (RESERVED.has(id)) id = `${id}_col`;
  let unique = id;
  let n = 2;
  while (taken.has(unique)) unique = `${id}_${n++}`;
  taken.add(unique);
  return unique;
}

const BOOLEANS: Record<string, boolean> = { true: true, false: false, vrai: true, faux: false, oui: true, non: false };
// Espaces de milliers : espace, insécable, fine insécable.
const THOUSANDS = /[ \u00a0\u202f]/g;

/** Texte → nombre normalisé (« 1 234,5 » → « 1234.5 »), ou undefined. Les codes « 00123 » restent du texte. */
export function parseNumberText(raw: string): { value: string; integer: boolean } | undefined {
  const s = raw.trim().replace(THOUSANDS, '');
  if (/^[-+]?0\d/.test(s)) return undefined;
  if (/^[-+]?\d+$/.test(s)) return { value: s.replace(/^\+/, ''), integer: true };
  if (/^[-+]?\d+[.,]\d+$/.test(s)) return { value: s.replace(',', '.').replace(/^\+/, ''), integer: false };
  return undefined;
}

const pad = (n: number, len = 2) => String(n).padStart(len, '0');

function validDate(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** « 2025-03-01 », « 01/03/2025 » (JJ/MM/AAAA), avec heure facultative → forme ISO, ou undefined. */
function parseDateText(raw: string): { value: string; hasTime: boolean } | undefined {
  const m =
    raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/) ||
    raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return undefined;
  const iso = m[1].length === 4;
  const [y, mo, d] = iso ? [+m[1], +m[2], +m[3]] : [+m[3], +m[2], +m[1]];
  if (!validDate(y, mo, d)) return undefined;
  const day = `${pad(y, 4)}-${pad(mo)}-${pad(d)}`;
  if (m[4] === undefined) return { value: day, hasTime: false };
  if (+m[4] > 23 || +m[5] > 59 || +(m[6] || 0) > 59) return undefined;
  return { value: `${day} ${m[4]}:${m[5]}:${m[6] || '00'}`, hasTime: true };
}

function dateToIso(d: Date): { value: string; hasTime: boolean } {
  const day = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const hasTime = d.getUTCHours() + d.getUTCMinutes() + d.getUTCSeconds() > 0;
  return hasTime
    ? { value: `${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`, hasTime }
    : { value: day, hasTime };
}

// Marqueurs de valeur manquante usuels (pandas, Excel, rapports français) ; comparés en minuscules.
const MISSING_MARKERS = new Set(['n/a', 'na', '#n/a', 'n.a.', 'null', 'nan', 'none', 'n.d.', '-', '--', '—', '–', '?', '#div/0!', '#valeur!', '#value!', '#ref!', '#nombre!', '#num!']);

/** « N/A », « - », « #N/A »… : la cellule ne contient pas de valeur. */
export function isMissingMarker(value: unknown): boolean {
  return typeof value === 'string' && MISSING_MARKERS.has(value.trim().toLowerCase());
}

/** Valeur vide (→ NULL) : null, undefined, chaîne blanche ou marqueur de valeur manquante. */
export function isEmptyCell(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '') || isMissingMarker(value);
}

/** Types qu'une valeur non vide peut prendre (du plus précis au moins précis). */
function fits(value: unknown): Set<ImportColumnType> {
  const out = new Set<ImportColumnType>();
  if (value instanceof Date) {
    if (!Number.isNaN(value.getTime())) {
      out.add('timestamp');
      if (!dateToIso(value).hasTime) out.add('date');
    }
    return out;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return out;
    out.add('numeric');
    if (Number.isSafeInteger(value)) out.add('bigint');
    return out;
  }
  if (typeof value === 'boolean') {
    out.add('boolean');
    return out;
  }
  const s = String(value);
  const num = parseNumberText(s);
  if (num) {
    out.add('numeric');
    if (num.integer && Number.isSafeInteger(Number(num.value))) out.add('bigint');
  }
  // « 0/1 » n'est jamais un booléen : seuls les mots de la liste le sont.
  if (s.trim().toLowerCase() in BOOLEANS) out.add('boolean');
  const date = parseDateText(s);
  if (date) {
    out.add('timestamp');
    if (!date.hasTime) out.add('date');
  }
  return out;
}

const PRIORITY: ImportColumnType[] = ['bigint', 'numeric', 'boolean', 'date', 'timestamp'];

/** Suit, colonne par colonne, les types encore compatibles avec toutes les valeurs vues. */
export class ColumnTypeTracker {
  private candidates = new Set<ImportColumnType>(PRIORITY);
  private seen = false;
  example: string | null = null;

  observe(value: unknown): void {
    if (isEmptyCell(value)) return;
    if (this.example === null) this.example = displayValue(value).slice(0, 80);
    this.seen = true;
    if (!this.candidates.size) return;
    const ok = fits(value);
    for (const type of [...this.candidates]) if (!ok.has(type)) this.candidates.delete(type);
  }

  /** Type retenu ; `text` est le repli, jamais un échec. Une colonne entièrement vide est du texte. */
  get type(): ImportColumnType {
    if (!this.seen) return 'text';
    return PRIORITY.find((type) => this.candidates.has(type)) || 'text';
  }
}

/** Texte affichable : espaces de début et de fin retirés, espaces internes ramenés à un seul. */
export function displayValue(value: unknown): string {
  if (value instanceof Date) return dateToIso(value).value;
  return String(value).trim().replace(/\s+/g, ' ');
}

/** Valeur prête à passer en paramètre PostgreSQL pour le type détecté. */
export function convertCell(value: unknown, type: ImportColumnType): string | boolean | null {
  if (isEmptyCell(value)) return null;
  switch (type) {
    case 'bigint':
    case 'numeric':
      return typeof value === 'number' ? String(value) : parseNumberText(String(value))!.value;
    case 'boolean':
      return typeof value === 'boolean' ? value : BOOLEANS[String(value).trim().toLowerCase()];
    case 'date':
    case 'timestamp':
      return value instanceof Date ? dateToIso(value).value : parseDateText(String(value))!.value;
    default:
      return displayValue(value);
  }
}
