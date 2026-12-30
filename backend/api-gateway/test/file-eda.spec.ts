import { join } from 'node:path';
import { DatabaseService } from '../src/common/database/database.service';
import { DatasourceCryptoService } from '../src/common/crypto/datasource-crypto.service';
import { convertCell, isEmptyCell } from '../src/datasources/file-import/column-types';
import { isTotalRow, quantile, TableAudit, trancheLabel } from '../src/datasources/file-import/eda';
import { FileImportService } from '../src/datasources/file-import/file-import.service';
import { detectImportFormat } from '../src/datasources/file-import/file-readers';

const fixture = (name: string) => join(__dirname, 'fixtures', 'files', name);
const service = new FileImportService({ dbReady: false } as unknown as DatabaseService, {} as DatasourceCryptoService);
const analyzeFixture = async (name: string) => service.analyze(fixture(name), await detectImportFormat(fixture(name), name), name, {});

describe('Import de fichiers — EDA (nettoyage)', () => {
  it('lit les marqueurs de valeur manquante comme NULL', () => {
    for (const marker of ['N/A', 'n/a', '#N/A', 'NA', 'null', 'NaN', '-', '—', 'n.d.']) expect(isEmptyCell(marker)).toBe(true);
    expect(isEmptyCell('Nord')).toBe(false);
    expect(isEmptyCell(0)).toBe(false);
    expect(convertCell('N/A', 'numeric')).toBeNull();
  });

  it('normalise les espaces des textes', () => {
    expect(convertCell('  Cahier   à  spirale ', 'text')).toBe('Cahier à spirale');
  });

  it('reconnaît les lignes de total et de sous-total, pas un libellé qui contient « Total »', () => {
    expect(isTotalRow(['TOTAL', null, '5 000'])).toBe(true);
    expect(isTotalRow(['Sous-total Casablanca', '', '1 234'])).toBe(true);
    expect(isTotalRow([null, 'Total général', '12'])).toBe(true);
    expect(isTotalRow(['Grand total :', 3])).toBe(true);
    expect(isTotalRow(['TotalEnergies', 'Carburant', '12'])).toBe(false);
    expect(isTotalRow(['Total Maroc', 'Carburant', '12'])).toBe(false);
  });

  it('calcule les quantiles et des tranches lisibles et triables', () => {
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([1, 2, 3, 4], 0.25)).toBe(1.75);
    const edges = [100, 200, 300];
    expect(trancheLabel(50, edges)).toBe('1. ≤ 100');
    expect(trancheLabel(150, edges)).toBe('2. 100 – 200');
    expect(trancheLabel(300, edges)).toBe('3. 200 – 300');
    expect(trancheLabel(1500, edges)).toBe('4. > 300');
    expect(trancheLabel(null, edges)).toBeNull();
  });
});

describe('Import de fichiers — EDA sur un fichier brut', () => {
  it('écarte les totaux, garde les types malgré N/A et « - », harmonise les libellés', async () => {
    const report = await analyzeFixture('ventes_brutes.csv');
    const [table] = report.tables;
    expect(table.rowCount).toBe(37);
    expect(table.eda.totalRowsExcluded).toBe(2);
    const col = (name: string) => table.columns.find((c) => c.name === name)!;

    expect(col('montant')).toMatchObject({ type: 'numeric', role: 'measure' });
    expect(col('montant').profile.missingMarkers).toBe(1);
    expect(col('quantite')).toMatchObject({ type: 'bigint', role: 'measure' });
    expect(col('quantite').profile.missingMarkers).toBe(1);
    expect(col('date_col')).toMatchObject({ type: 'date', role: 'date' });

    expect(col('region').role).toBe('dimension');
    expect(col('region').profile.distinct).toBe(4);
    expect(col('region').profile.variants).toEqual(
      expect.arrayContaining([
        { to: 'Casablanca', from: expect.arrayContaining(['casablanca', 'CASABLANCA']) },
        { to: 'Fès', from: ['Fes'] }
      ])
    );
    expect(col('produit').example).toBe('Stylo');
    // Un petit nombre d'entiers sans nom de mesure : code de catégorie, pas une somme.
    expect(col('agence')).toMatchObject({ type: 'bigint', role: 'dimension' });

    // Bornes IQR de Tukey calculées sur les montants ; 99 999 est au-delà.
    const [low, high] = col('montant').profile.outlierBounds!;
    expect(low).toBeLessThan(100);
    expect(high).toBeGreaterThan(189);
    expect(high).toBeLessThan(99_999);
    expect(report.warnings.join('\n')).toContain('2 ligne(s) de total');
  });

  it('produit une dimension « tranche » quand le fichier n’en a aucune', async () => {
    const report = await analyzeFixture('mesures_seules.csv');
    const [table] = report.tables;
    expect(table.columns.filter((c) => c.role === 'dimension').map((c) => c.name)).toEqual(['tranche_montant']);
    const tranche = table.columns.find((c) => c.name === 'tranche_montant')!;
    expect(tranche).toMatchObject({ type: 'text', originalName: 'Tranche de Montant', derivedFrom: { column: 'montant' } });
    expect(tranche.derivedFrom!.edges).toHaveLength(3);
    expect(table.eda.derivedColumns).toEqual(['tranche_montant']);
    expect(report.warnings.join('\n')).toContain('aucune dimension');
  });
});

describe('Import de fichiers — EDA au chargement', () => {
  it('compte les valeurs aberrantes, les doublons et calcule la tranche', async () => {
    const report = await analyzeFixture('ventes_brutes.csv');
    const [table] = report.tables;
    const audit = new TableAudit(table);
    const montant = table.columns.findIndex((c) => c.name === 'montant');
    const rows = [
      ['Rabat', 'Stylo', '1', '120.00', '2', '2025-03-01'],
      ['Rabat', 'Stylo', '1', '120.00', '2', '2025-03-01'],
      ['Rabat', 'Stylo', '1', '99999.00', '2', '2025-03-02']
    ];
    for (const row of rows) audit.observe(row);
    const warnings = audit.finish();
    expect(table.eda.duplicateRows).toBe(1);
    expect(table.columns[montant].profile.outliers).toBe(1);
    expect(warnings.join('\n')).toContain('1 ligne(s) en double');
    expect(warnings.join('\n')).toContain('valeur(s) aberrante(s)');
  });

  it('remplace une variante par le libellé retenu', async () => {
    const report = await analyzeFixture('ventes_brutes.csv');
    const audit = new TableAudit(report.tables[0]);
    const row = audit.prepare(['  CASABLANCA ', 'Stylo', '1', '120', '2', '01/03/2025']);
    expect(row[0]).toBe('Casablanca');
    expect(row[3]).toBe('120');
    expect(row[5]).toBe('2025-03-01');
  });

  it('remplit la tranche dérivée à partir de la mesure', async () => {
    const report = await analyzeFixture('mesures_seules.csv');
    const audit = new TableAudit(report.tables[0]);
    const row = audit.prepare(['60', '3']);
    expect(row).toHaveLength(3);
    expect(row[2]).toMatch(/^1\. ≤ /);
  });
});
