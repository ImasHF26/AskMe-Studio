/** Passage d'une réponse du chat à un widget de tableau de bord. */
import type { ChartType, Row } from './chart';
import type { ChatAnswerInfo, Dashboard, DashboardWidget, DashboardWidgetPosition } from '../types';

export interface PinnableChart {
  messageId: string;
  narrative: string;
  info: ChatAnswerInfo;
  columns: string[];
  rows: Row[];
  chartType: ChartType;
}

/** Un tableau « épinglés » par source : un tableau de bord est toujours lié à une seule source. */
export const isPinnedBoard = (board: Dashboard, datasourceId?: string) =>
  board.config?.pinned === true && board.datasourceId === datasourceId;

export const widgetOfMessage = (board: Dashboard | undefined, messageId: string): DashboardWidget | undefined =>
  board?.widgets.find((widget) => widget.config.sourceMessageId === messageId);

/** Première place libre sur la grille de 12 colonnes, de haut en bas : à gauche, puis à droite. */
export function freePosition(widgets: Array<{ position: DashboardWidgetPosition }>, w: number, h: number): DashboardWidgetPosition {
  const taken = (x: number, y: number) =>
    widgets.some(({ position: p }) => x < p.x + p.w && x + w > p.x && y < p.y + p.h && y + h > p.y);
  for (let y = 0; ; y += 1) {
    for (const x of new Set([0, 12 - w])) if (!taken(x, y)) return { x, y, w, h };
  }
}

export function widgetFromAnswer(chart: PinnableChart, board: Pick<Dashboard, 'widgets'>) {
  const { info, chartType } = chart;
  const table = chartType === 'table';
  const question = info.question.trim().replace(/\s+/g, ' ');
  return {
    title: question.length > 72 ? `${question.slice(0, 69)}…` : question,
    type: table ? ('table' as const) : ('chart' as const),
    position: freePosition(board.widgets, table ? 12 : 6, table ? 5 : 6),
    query: info.sql,
    chartType,
    config: {
      sourceMessageId: chart.messageId,
      datasourceId: info.datasourceId,
      prompt: info.question,
      generatedSql: info.sql,
      chartReason: info.chartReason,
      chartConfig: { chartType, recommendedChartType: chartType, visualTheme: 'askme-premium' },
      columns: chart.columns,
      rows: chart.rows,
      narrative: chart.narrative,
      executionMs: info.executionMs,
      semanticContext: {
        confidence: info.confidence,
        reasoning: info.reasoning,
        usedEntities: info.usedEntities || [],
        provenance: info.provenance,
        warnings: info.warnings || []
      }
    }
  };
}
