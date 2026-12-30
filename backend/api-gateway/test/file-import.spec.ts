import ExcelJS from 'exceljs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseService } from '../src/common/database/database.service';
import { DatasourceCryptoService } from '../src/common/crypto/datasource-crypto.service';
import { ColumnTypeTracker, convertCell, toSqlIdentifier } from '../src/datasources/file-import/column-types';
import { FileImportService } from '../src/datasources/file-import/file-import.service';
import { cellValue, detectImportFormat } from '../src/datasources/file-import/file-readers';

const FIXTURES = join(__dirname, 'fixtures', 'files');
const fixture = (name: string) => join(FIXTURES, name);

// analyze() ne touche pas à la base : un DatabaseService vide suffit.
const service = new FileImportService({ dbReady: false } as unknown as DatabaseService, {} as DatasourceCryptoService);
const analyzeFixture = async (name: string, options = {}) =>
  service.analyze(fixture(name), await detectImportFormat(fixture(name), name), name, options);

const typesOf = (types: unknown[]) => {
  const tracker = new ColumnTypeTracker();
  types.forEach((v) => tracker.observe(v));
  return tracker.type;
};

describe('Import de fichiers — noms et types (§9.5, §9.6)', () => {
  it('produit des identifiants SQL sûrs et uniques', () => {
    const taken = new Set<string>();
    expect(toSqlIdentifier("Chiffre d'affaires (DH)", taken, 'c1')).toBe('chiffre_d_affaires_dh');
    expect(toSqlIdentifier('Montant', taken, 'c2')).toBe('montant');
    expect(toSqlIdentifier('Montant', taken, 'c3')).toBe('montant_2');
    expect(toSqlIdentifier('2025 total', taken, 'c4')).toBe('c_2025_total');
    expect(toSqlIdentifier('select', taken, 'c5')).toBe('select_col');
    expect(toSqlIdentifier('', taken, 'colonne_6')).toBe('colonne_6');
    expect(toSqlIdentifier('"; DROP TABLE x; --', taken, 'c7')).toBe('drop_table_x');
  });

  it('déduit le type sur toutes les valeurs, avec repli en texte', () => {
    expect(typesOf(['12', '-3', '1 200'])).toBe('bigint');
    expect(typesOf(['12,50', '1 234,5', '3.14', '7'])).toBe('numeric');
    expect(typesOf(['oui', 'Non', 'VRAI'])).toBe('boolean');
    expect(typesOf(['2025-03-01', '01/03/2025'])).toBe('date');
    expect(typesOf(['2025-03-01 14:30', '2025-03-02'])).toBe('timestamp');
    expect(typesOf(['01000', '00123', '10000'])).toBe('text'); // codes : zéros conservés
    expect(typesOf(['0', '1', '1'])).toBe('bigint'); // 0/1 n'est pas un booléen
    expect(typesOf(['31/02/2025'])).toBe('text'); // date impossible
    expect(typesOf(['12', 'n/a'])).toBe('bigint'); // n/a : valeur manquante, pas du texte
    expect(typesOf(['12', 'Nord'])).toBe('text');
    expect(typesOf(['', null, undefined])).toBe('text');
    expect(typesOf([3, 4.5])).toBe('numeric');
    expect(typesOf([new Date(Date.UTC(2025, 0, 1)), new Date(Date.UTC(2025, 0, 1, 9, 30))])).toBe('timestamp');
  });

  it('convertit les valeurs pour PostgreSQL', () => {
    expect(convertCell('1 234,50', 'numeric')).toBe('1234.50');
    expect(convertCell('15/03/2025', 'date')).toBe('2025-03-15');
    expect(convertCell('Oui', 'boolean')).toBe(true);
    expect(convertCell('  ', 'text')).toBeNull();
    expect(convertCell(new Date(Date.UTC(2025, 2, 1, 14, 30)), 'timestamp')).toBe('2025-03-01 14:30:00');
  });

  it('garde le résultat des formules Excel, jamais la formule', () => {
    expect(cellValue({ formula: 'B2*2', result: 21 })).toBe(21);
    expect(cellValue({ formula: '1/0' })).toBeNull();
    expect(cellValue({ formula: '1/0', result: { error: '#DIV/0!' } })).toBeNull();
    expect(cellValue({ error: '#N/A' })).toBeNull();
    expect(cellValue({ richText: [{ text: 'a' }, { text: 'b' }] })).toBe('ab');
    expect(cellValue({ text: 'lien', hyperlink: 'https://x' })).toBe('lien');
  });
});

describe('Import de fichiers — lecture (§9.3, §9.4)', () => {
  it('CSV séparé par des virgules, UTF-8', async () => {
    const report = await analyzeFixture('ventes_virgule.csv');
    expect(report).toMatchObject({ format: 'csv', encoding: 'utf-8', delimiter: ',' });
    const [table] = report.tables;
    expect(table).toMatchObject({ name: 'ventes_virgule', rowCount: 4 });
    expect(table.columns.map((c) => [c.name, c.type])).toEqual([
      ['region', 'text'],
      ['produit', 'text'],
      ['montant', 'numeric'],
      ['quantite', 'bigint'],
      ['date_vente', 'date']
    ]);
  });

  it('CSV français : « ; », virgule décimale, JJ/MM/AAAA, Windows-1252', async () => {
    const report = await analyzeFixture('ventes_fr.csv');
    expect(report).toMatchObject({ encoding: 'windows-1252', delimiter: ';' });
    const columns = report.tables[0].columns;
    expect(columns.map((c) => c.originalName)).toEqual(['Région', 'Catégorie', "Chiffre d'affaires (DH)", 'Date']);
    expect(columns.map((c) => [c.name, c.type])).toEqual([
      ['region', 'text'],
      ['categorie', 'text'],
      ['chiffre_d_affaires_dh', 'numeric'],
      ['date_col', 'date']
    ]);
    expect(columns[1].example).toBe('Électronique');
  });

  it('retire le BOM UTF-8 de la première colonne', async () => {
    const report = await analyzeFixture('bom_utf8.csv');
    expect(report.tables[0].columns.map((c) => c.name)).toEqual(['ville', 'habitants']);
  });

  it('nettoie les en-têtes vides, en double, accentués et réservés', async () => {
    const report = await analyzeFixture('entetes_sales.csv');
    expect(report.tables[0].columns.map((c) => c.name)).toEqual([
      'montant',
      'colonne_2',
      'montant_2',
      'annee',
      'select_col',
      'c_2025_total',
      'prix'
    ]);
  });

  it('garde les codes à zéro initial en texte et ne prend pas 0/1 pour un booléen', async () => {
    const columns = (await analyzeFixture('codes.csv')).tables[0].columns;
    expect(columns.map((c) => [c.name, c.type])).toEqual([
      ['code_postal', 'text'],
      ['actif', 'boolean'],
      ['flag', 'bigint'],
      ['quantite', 'bigint']
    ]);
  });

  it('sans ligne d’en-tête : colonnes colonne_1, colonne_2…', async () => {
    const report = await analyzeFixture('bom_utf8.csv', { header: false });
    expect(report.tables[0].rowCount).toBe(3);
    expect(report.tables[0].columns.map((c) => c.name)).toEqual(['colonne_1', 'colonne_2']);
  });

  it('refuse un faux .xlsx (signature), un .xls et une autre extension', async () => {
    await expect(detectImportFormat(fixture('faux.xlsx'), 'faux.xlsx')).rejects.toThrow('classeur Excel valide');
    await expect(detectImportFormat(fixture('ancien.xls'), 'ancien.xls')).rejects.toThrow('.xlsx');
    await expect(detectImportFormat(fixture('codes.csv'), 'codes.txt')).rejects.toThrow('.csv ou .xlsx');
  });

  describe('XLSX', () => {
    let dir: string;
    let path: string;

    beforeAll(async () => {
      dir = mkdtempSync(join(tmpdir(), 'askme-xlsx-'));
      path = join(dir, 'ventes.xlsx');
      const wb = new ExcelJS.Workbook();
      const ventes = wb.addWorksheet('Ventes 2025');
      ventes.addRow(['Région', 'Montant', 'Date', 'Double']);
      ventes.addRow(['Nord', 10.5, new Date(Date.UTC(2025, 2, 1)), { formula: 'B2*2', result: 21 }]);
      ventes.addRow(['Sud', 3, new Date(Date.UTC(2025, 2, 2)), { formula: '1/0', result: { error: '#DIV/0!' } }]);
      ventes.addRow(['Est', 4, new Date(Date.UTC(2025, 2, 3)), { formula: 'B4*2', result: 8 }]);
      ventes.mergeCells('A5:B5');
      ventes.getCell('A5').value = 'Ouest';
      wb.addWorksheet('Vide');
      const clients = wb.addWorksheet('Clients');
      clients.addRow(['client', 'ville']);
      clients.addRow(['C1', 'Rabat']);
      const cachee = wb.addWorksheet('Brouillon', { state: 'hidden' });
      cachee.addRow(['secret']);
      await wb.xlsx.writeFile(path);
    });

    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    it('une table par feuille non vide, formules lues par leur résultat, feuille cachée ignorée', async () => {
      const report = await service.analyze(path, 'excel', 'ventes.xlsx', {});
      expect(report.tables.map((t) => [t.name, t.sourceName, t.rowCount])).toEqual([
        ['ventes_2025', 'Ventes 2025', 4],
        ['clients', 'Clients', 1]
      ]);
      expect(report.tables[0].columns.map((c) => [c.name, c.type])).toEqual([
        ['region', 'text'],
        ['montant', 'numeric'],
        ['date_col', 'date'],
        ['double', 'bigint']
      ]);
      expect(report.warnings).toEqual(['Feuille cachée ignorée : « Brouillon ».']);
    });
  });
});
