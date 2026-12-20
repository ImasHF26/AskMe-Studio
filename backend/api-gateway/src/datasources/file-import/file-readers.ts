/**
 * Lecture des fichiers déposés (optionCSV_XLSX.md §9.3 et §9.4) : contrôle de la signature,
 * encodage et séparateur du CSV, feuilles du XLSX. Ne touche pas à la base.
 */
import { BadRequestException } from '@nestjs/common';
import { open, readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { parse } from 'csv-parse';
import { parse as parseSync } from 'csv-parse/sync';
import ExcelJS from 'exceljs';

export type ImportFormat = 'csv' | 'excel';

export interface CsvReadOptions {
  /** Séparateur imposé par l'utilisateur ; sinon détecté. */
  delimiter?: string;
}

export interface SheetRows {
  /** Nom de la feuille (XLSX) ou du fichier (CSV). */
  name: string;
  rows: AsyncIterable<unknown[]>;
}

export const CSV_DELIMITERS = [',', ';', '\t', '|'];

/** Format d'après l'extension, confirmé par la signature réelle du fichier. */
export async function detectImportFormat(path: string, originalName: string): Promise<ImportFormat> {
  const ext = extname(originalName || '').toLowerCase();
  if (ext === '.xls') {
    throw new BadRequestException('Les fichiers .xls ne sont pas acceptés : enregistrez le fichier au format .xlsx.');
  }
  if (ext === '.xlsx') {
    const handle = await open(path, 'r');
    try {
      const head = Buffer.alloc(4);
      await handle.read(head, 0, 4, 0);
      if (!head.equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) {
        throw new BadRequestException("Ce fichier .xlsx n'est pas un classeur Excel valide.");
      }
    } finally {
      await handle.close();
    }
    return 'excel';
  }
  if (ext === '.csv') return 'csv';
  throw new BadRequestException('Format non pris en charge : déposez un fichier .csv ou .xlsx.');
}

/** UTF-8 (BOM retiré) si le contenu est valide, sinon Windows-1252 (CSV enregistré par Excel en français). */
export function decodeCsv(buffer: Buffer): { text: string; encoding: 'utf-8' | 'windows-1252' } {
  if (buffer.includes(0)) {
    throw new BadRequestException("Ce fichier n'est pas un CSV texte (octet nul trouvé).");
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(buffer), encoding: 'windows-1252' };
  }
}

/** Séparateur qui donne, sur les 20 premières lignes, un nombre de colonnes stable et supérieur à 1. */
export function detectCsvDelimiter(text: string): string {
  const sample = text.slice(0, 64 * 1024);
  const cut = sample.length < text.length ? sample.slice(0, sample.lastIndexOf('\n') + 1) || sample : sample;
  let best = { delimiter: ',', columns: 1 };
  for (const delimiter of CSV_DELIMITERS) {
    let records: string[][];
    try {
      records = parseSync(cut, { delimiter, relax_column_count: true, relax_quotes: true, skip_empty_lines: true, to: 20 });
    } catch {
      continue;
    }
    if (!records.length) continue;
    const columns = records[0].length;
    if (columns > 1 && records.every((r) => r.length === columns) && columns > best.columns) {
      best = { delimiter, columns };
    }
  }
  return best.delimiter;
}

async function* csvRows(text: string, delimiter: string): AsyncGenerator<unknown[]> {
  const parser = Readable.from([text]).pipe(
    parse({ delimiter, relax_column_count: true, relax_quotes: true, skip_empty_lines: true, skip_records_with_empty_values: true })
  );
  for await (const record of parser) yield record as unknown[];
}

/** Valeur exploitable d'une cellule Excel : jamais une formule. */
export function cellValue(v: unknown): unknown {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as Record<string, any>;
    if ('formula' in o || 'sharedFormula' in o || 'result' in o) {
      const r = o.result;
      return r && typeof r === 'object' && !(r instanceof Date) ? null : r ?? null; // résultat en erreur → NULL
    }
    if (Array.isArray(o.richText)) return o.richText.map((t: { text: string }) => t.text).join('');
    if ('text' in o) return o.text; // lien hypertexte
    if ('error' in o) return null; // #DIV/0!, #N/A…
  }
  return v ?? null;
}

async function* xlsxRows(worksheet: AsyncIterable<any>): AsyncGenerator<unknown[]> {
  for await (const row of worksheet) {
    const values = Array.isArray(row.values) ? (row.values as unknown[]).slice(1) : [];
    const cells = Array.from(values, (v) => cellValue(v));
    if (cells.some((c) => c !== null && c !== undefined && String(c).trim() !== '')) yield cells;
  }
}

/**
 * Feuilles du fichier, chacune avec ses lignes (cellules brutes). Lecture en flux.
 * `csv` : renvoie aussi l'encodage et le séparateur retenus, pour le rapport.
 */
export async function openSheets(
  path: string,
  format: ImportFormat,
  baseName: string,
  options: CsvReadOptions,
  warnings: string[]
): Promise<{ sheets: AsyncIterable<SheetRows>; encoding?: string; delimiter?: string }> {
  if (format === 'csv') {
    // shortcut: le CSV (50 Mo max) est décodé en mémoire avant l'analyse en flux ; passer à un décodage en flux si la limite augmente.
    const { text, encoding } = decodeCsv(await readFile(path));
    const delimiter = options.delimiter && CSV_DELIMITERS.includes(options.delimiter) ? options.delimiter : detectCsvDelimiter(text);
    async function* one(): AsyncGenerator<SheetRows> {
      yield { name: baseName, rows: csvRows(text, delimiter) };
    }
    return { sheets: one(), encoding, delimiter };
  }

  const reader = new ExcelJS.stream.xlsx.WorkbookReader(path, {
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    styles: 'cache', // nécessaire pour reconnaître les dates (format de nombre)
    worksheets: 'emit'
  });
  async function* sheets(): AsyncGenerator<SheetRows> {
    for await (const worksheet of reader as AsyncIterable<any>) {
      const name = String(worksheet.name || `feuille_${worksheet.id}`);
      if (worksheet.state && worksheet.state !== 'visible') {
        warnings.push(`Feuille cachée ignorée : « ${name} ».`);
        for await (const _row of worksheet) void _row; // la feuille doit être consommée pour passer à la suivante
        continue;
      }
      yield { name, rows: xlsxRows(worksheet) };
    }
  }
  return { sheets: sheets() };
}
