import { Injectable } from '@nestjs/common';

export interface ForecastComputation {
  isForecastRequested: boolean;
  hasSufficientHistory: boolean;
  targetPeriodLabel?: string;
  timeColumn?: string;
  metricColumn?: string;
  historicalCount: number;
  predictedValue?: number;
  rSquared?: number;
  slope?: number;
  cagrPercent?: number;
  explanation: string;
  enrichedRows: Array<Record<string, string | number | null>>;
  enrichedColumns: string[];
}

@Injectable()
export class StatisticalForecastService {
  // Comparés au texte normalisé (sans accents) : « prévoir », « prédis-moi »… doivent déclencher la prévision.
  private readonly forecastKeywords = [
    'prevoir',
    'prevois',
    'prevoit',
    'predis',
    'predit',
    'predict',
    'anticiper',
    'predire',
    'prédire',
    'prediction',
    'prédiction',
    'prevision',
    'prévision',
    'previsions',
    'prévisions',
    'forecast',
    'forecasting',
    'projeter',
    'projection',
    'projections',
    'estimer pour',
    'estimation pour',
    'tendance future',
    'perspective',
    'perspectives'
  ];

  public isForecastQuestion(question: string): boolean {
    const normalized = this.normalizeText(question);
    return this.forecastKeywords.some((keyword) => normalized.includes(keyword));
  }

  public extractTargetYear(question: string): number | undefined {
    const match = question.match(/\b(202[6-9]|203\d)\b/);
    if (match) return parseInt(match[1], 10);
    const normalized = this.normalizeText(question);
    if (normalized.includes('annee prochaine') || normalized.includes('an prochain') || normalized.includes('next year')) {
      return new Date().getFullYear() + 1;
    }
    return undefined;
  }

  public applyForecast(
    question: string,
    columns: string[],
    rows: Array<Record<string, string | number | null>>
  ): ForecastComputation {
    if (!this.isForecastQuestion(question) || !rows.length) {
      return {
        isForecastRequested: false,
        hasSufficientHistory: false,
        historicalCount: rows.length,
        explanation: '',
        enrichedRows: rows,
        enrichedColumns: columns
      };
    }

    // Colonnes année + mois séparées (avec ou sans trimestre), sinon une seule colonne de temps.
    const named = (names: string[]) => columns.find((c) => names.includes(this.normalizeText(c)));
    const yearCol = named(['annee', 'year']);
    const monthCol = named(['mois', 'month', 'numero_mois', 'month_number']);
    const quarterCol = named(['trimestre', 'quarter']);
    const split = Boolean(yearCol && monthCol && rows.every((row) => this.monthOf(row[monthCol!]) !== undefined));
    const timeCol = split ? monthCol : this.findTimeColumn(columns, rows);
    const metricCol = this.findMetricColumn(columns.filter((c) => !split || (c !== yearCol && c !== quarterCol)), timeCol);

    if (!timeCol || !metricCol) {
      return {
        isForecastRequested: true,
        hasSufficientHistory: false,
        historicalCount: rows.length,
        explanation: 'Impossible d’identifier une dimension temporelle et une métrique numérique dans les résultats pour calculer une prévision.',
        enrichedRows: rows,
        enrichedColumns: columns
      };
    }

    // Période de chaque ligne : une date « 2024-03-01 » est un mois, pas l'année 2024.
    const periods = rows.map((row) =>
      split ? this.periodOf(row[yearCol!], this.monthOf(row[monthCol!])) : this.parsePeriod(row[timeCol])
    );
    const monthly = periods.some((p) => p?.month !== undefined && p.month !== 1) || (split && periods.length > 0);
    const index = (p: { year: number; month?: number }) => (monthly ? p.year * 12 + (p.month ?? 1) - 1 : p.year);

    // Extraire les points ordonnés (x, y)
    const points: Array<{ rawX: string | number; numX: number; numY: number; originalRow: Record<string, string | number | null> }> = [];
    rows.forEach((row, i) => {
      const valY = parseFloat(String(row[metricCol]).replace(/[^0-9.-]/g, ''));
      const period = periods[i];
      if (period && !isNaN(valY)) points.push({ rawX: row[timeCol] as string | number, numX: index(period), numY: valY, originalRow: row });
    });

    points.sort((a, b) => a.numX - b.numX);

    if (points.length < 2) {
      const singleYear = points[0]?.rawX || 'actuelle';
      const singleVal = points[0]?.numY || 0;
      return {
        isForecastRequested: true,
        hasSufficientHistory: false,
        timeColumn: timeCol,
        metricColumn: metricCol,
        historicalCount: points.length,
        explanation: `L'historique disponible ne contient qu'une seule période (${singleYear} : ${singleVal}). Au moins deux périodes comparables sont nécessaires pour établir une projection statistique fiable.`,
        enrichedRows: rows,
        enrichedColumns: columns
      };
    }

    // Régression linéaire : y = a * x + b
    const n = points.length;
    const meanX = points.reduce((sum, p) => sum + p.numX, 0) / n;
    const meanY = points.reduce((sum, p) => sum + p.numY, 0) / n;
    let num = 0;
    let den = 0;
    let ssTot = 0;
    for (const p of points) {
      num += (p.numX - meanX) * (p.numY - meanY);
      den += (p.numX - meanX) ** 2;
      ssTot += (p.numY - meanY) ** 2;
    }
    const slope = den !== 0 ? num / den : 0;
    const intercept = meanY - slope * meanX;
    const ssRes = points.reduce((sum, p) => sum + (p.numY - (slope * p.numX + intercept)) ** 2, 0);
    const rSquared = ssTot > 0 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 1;

    // Cible : l'année demandée (jusqu'à décembre pour une série mensuelle, 24 mois au plus), sinon la période suivante.
    const explicitTargetYear = this.extractTargetYear(question);
    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];
    const lastX = lastPoint.numX;
    const wanted = explicitTargetYear === undefined ? lastX + 1 : monthly ? explicitTargetYear * 12 + 11 : explicitTargetYear;
    const targets = monthly
      ? Array.from({ length: Math.min(24, Math.max(1, wanted - lastX)) }, (_, i) => lastX + 1 + i)
      : [Math.max(wanted, lastX + 1)];
    const predict = (x: number) => Math.max(0, Math.round((slope * x + intercept) * 100) / 100);

    // La ligne prévue reprend le format de l'historique (nombre, « 2025-07 », « 2025-07-01 ») ; « Type » la distingue.
    const sample = lastPoint.originalRow;
    const forecastRows = targets.map((x) => {
      const year = monthly ? Math.floor(x / 12) : x;
      const month = monthly ? (x % 12) + 1 : undefined;
      const row: Record<string, string | number | null> = {};
      if (split) {
        row[yearCol!] = this.sameFormat(sample[yearCol!], String(year), year);
        if (quarterCol) row[quarterCol] = this.sameFormat(sample[quarterCol], String(Math.ceil(month! / 3)), Math.ceil(month! / 3));
        row[monthCol!] = this.sameFormat(sample[monthCol!], String(month), month!);
      } else {
        row[timeCol] = this.formatPeriod(sample[timeCol], year, month);
      }
      row[metricCol] = predict(x);
      row.Type = 'Prévision';
      return row;
    });
    const label = (row: Record<string, string | number | null>) =>
      split ? `${row[yearCol!]}-${String(row[monthCol!]).padStart(2, '0')}` : String(row[timeCol]);
    const targetLabel = label(forecastRows[forecastRows.length - 1]);
    const predictedValue = forecastRows[forecastRows.length - 1][metricCol] as number;

    // Taux de croissance global (CAGR), sur la durée réelle en années
    const yearsDiff = (lastX - firstPoint.numX) / (monthly ? 12 : 1);
    let cagrPercent: number | undefined;
    if (yearsDiff > 0 && firstPoint.numY > 0) {
      cagrPercent = Math.round((Math.pow(lastPoint.numY / firstPoint.numY, 1 / yearsDiff) - 1) * 1000) / 10;
    }

    // Formatage de l'explication
    const slopeDirection = slope >= 0 ? `+${slope.toFixed(1)}` : `${slope.toFixed(1)}`;
    const span = forecastRows.length > 1 ? `de ${label(forecastRows[0])} à ${targetLabel}` : `pour ${targetLabel}`;
    const history = (p: (typeof points)[number]) => (split ? label(p.originalRow) : String(p.rawX));
    const explanation = `Projection statistique ${span} : sur la base de l'historique ${history(firstPoint)} – ${history(lastPoint)} (tendance de ${slopeDirection} par ${monthly ? 'mois' : 'période'}, R² = ${rSquared.toFixed(2)}), le volume estimé s'établit à ${predictedValue.toLocaleString('fr-FR')}${forecastRows.length > 1 ? ` en ${targetLabel}` : ''}.`;

    const enrichedRows: Array<Record<string, string | number | null>> = [
      ...rows.map((row) => ({ ...row, Type: 'Historique' })),
      ...forecastRows
    ];
    const enrichedColumns = columns.includes('Type') ? columns : [...columns, 'Type'];

    return {
      isForecastRequested: true,
      hasSufficientHistory: true,
      targetPeriodLabel: targetLabel,
      timeColumn: timeCol,
      metricColumn: metricCol,
      historicalCount: points.length,
      predictedValue,
      rSquared: Math.round(rSquared * 100) / 100,
      slope: Math.round(slope * 100) / 100,
      cagrPercent,
      explanation,
      enrichedRows,
      enrichedColumns
    };
  }

  private monthOf(value: unknown): number | undefined {
    const month = Number(value);
    return Number.isInteger(month) && month >= 1 && month <= 12 ? month : undefined;
  }

  private periodOf(year: unknown, month: number | undefined): { year: number; month?: number } | undefined {
    const y = this.parseNumericTime(year);
    return y === undefined ? undefined : { year: y, month };
  }

  /** « 2024-03-01 » ou « 2024-03 » → mars 2024 ; « 2024 », 2024 ou « FY2024 » → l'année. */
  private parsePeriod(value: unknown): { year: number; month?: number } | undefined {
    const monthMatch = typeof value === 'string' ? value.match(/^(\d{4})-(\d{2})/) : null;
    if (monthMatch) return { year: Number(monthMatch[1]), month: Number(monthMatch[2]) };
    return this.periodOf(value, undefined);
  }

  private formatPeriod(sample: unknown, year: number, month?: number): string | number {
    if (typeof sample === 'number') return year;
    const text = String(sample ?? '');
    if (month !== undefined && /^\d{4}-\d{2}/.test(text)) return text.replace(/^\d{4}-\d{2}/, `${year}-${String(month).padStart(2, '0')}`);
    if (/\b(19|20)\d\d\b/.test(text)) return text.replace(/\b(19|20)\d\d\b/, String(year));
    return year;
  }

  /** Reprend la forme de l'exemple : nombre, texte, ou texte préfixé (« T4 » → « T1 »). */
  private sameFormat(sample: unknown, text: string, number: number): string | number {
    if (typeof sample === 'number') return number;
    const prefix = String(sample ?? '').match(/^\D*/)?.[0] ?? '';
    return `${prefix}${text}`;
  }

  private findTimeColumn(columns: string[], rows: Array<Record<string, string | number | null>>): string | undefined {
    const timeCandidates = ['annee', 'year', 'date', 'mois', 'month', 'period', 'full_date'];
    for (const cand of timeCandidates) {
      const found = columns.find((c) => this.normalizeText(c).includes(cand));
      if (found) return found;
    }
    // Chercher par inspection des valeurs
    if (rows.length) {
      for (const col of columns) {
        const val = rows[0][col];
        if (this.parseNumericTime(val) !== undefined) return col;
      }
    }
    return columns[0];
  }

  private findMetricColumn(columns: string[], timeColumn?: string): string | undefined {
    const metricCandidates = ['nombre_ventes', 'quantite_vendue', 'chiffre_affaires', 'total_amount', 'quantity', 'sales', 'profit', 'ca'];
    for (const cand of metricCandidates) {
      const found = columns.find((c) => this.normalizeText(c).includes(cand));
      if (found && found !== timeColumn) return found;
    }
    return columns.find((c) => c !== timeColumn);
  }

  private parseNumericTime(value: unknown): number | undefined {
    if (typeof value === 'number') return value;
    if (typeof value === 'string') {
      const yearMatch = value.match(/\b(19\d\d|20\d\d)\b/);
      if (yearMatch) return parseInt(yearMatch[1], 10);
      const num = parseFloat(value);
      if (!isNaN(num) && num > 1900 && num < 2100) return num;
    }
    return undefined;
  }

  private normalizeText(text: string): string {
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }
}
