import { BadRequestException, Controller, Get, Post, Body, Headers, NotFoundException, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AppService } from '../app.service';
import { AIMonitoringService } from './ai-monitoring.service';
import { Roles } from '../auth/auth.guard';

@ApiTags('AI Monitoring')
@ApiBearerAuth()
@Controller('/api/v1/monitoring')
export class AIMonitoringController {
  constructor(
    private readonly appService: AppService,
    private readonly monitoringService: AIMonitoringService
  ) {}

  @Roles('Admin')
  @Get('/overview')
  @ApiOperation({ summary: 'Récupérer les KPI globaux de monitoring IA' })
  async getOverview(
    @Query('period') period: string | undefined
  ) {
    return this.monitoringService.getOverview(period || '7d');
  }

  @Roles('Admin')
  @Get('/llm-analytics')
  @ApiOperation({ summary: 'Récupérer les analyses de consommation LLM' })
  async getLlmAnalytics(
    @Query('period') period: string | undefined
  ) {
    return this.monitoringService.getLlmAnalytics(period || '7d');
  }

  @Roles('Admin')
  @Get('/query-analytics')
  @ApiOperation({ summary: 'Récupérer la fiabilité Text-to-SQL' })
  async getQueryAnalytics(
    @Query('period') period: string | undefined
  ) {
    return this.monitoringService.getQueryAnalytics(period || '7d');
  }

  @Roles('Admin')
  @Get('/performance')
  @ApiOperation({ summary: 'Récupérer les métriques de performance et latence (P50, P95, P99)' })
  async getPerformance(
    @Query('period') period: string | undefined
  ) {
    return this.monitoringService.getPerformanceMetrics(period || '7d');
  }

  @Roles('Admin')
  @Get('/cost-metrics')
  @ApiOperation({ summary: 'Récupérer les métriques de coût et consommation de tokens' })
  async getCostMetrics(
    @Query('period') period: string | undefined
  ) {
    return this.monitoringService.getCostMetrics(period || '7d');
  }

  @Roles('Admin')
  @Get('/feedback')
  @ApiOperation({ summary: 'Récupérer les statistiques de satisfaction et feedback' })
  async getFeedback(
    @Query('period') period: string | undefined
  ) {
    return this.monitoringService.getFeedbackAnalytics(period || '7d');
  }

  @Roles('Admin')
  @Get('/history')
  @ApiOperation({ summary: 'Consulter l’historique des traces de monitoring IA' })
  async getHistory(
    @Query('period') period: string | undefined,
    @Query('limit') limit: string | undefined
  ) {
    return this.monitoringService.getHistory(period || '7d', Math.min(Math.max(1, Number(limit) || 50), 500));
  }

  @Post('/feedback')
  @ApiOperation({ summary: 'Soumettre un feedback utilisateur sur une interaction (pouce haut / pouce bas)' })
  async recordFeedback(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: { traceId: string; score: number }
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    if (typeof body?.traceId !== 'string' || !body.traceId.trim() || ![1, -1].includes(body.score)) {
      throw new BadRequestException('Le feedback doit inclure un identifiant de trace et une note de 1 ou -1.');
    }
    const recorded = await this.monitoringService.recordUserFeedback(body.traceId.trim(), body.score, user.id);
    if (!recorded) throw new NotFoundException('Cette réponse ne peut pas être évaluée.');
    return { success: true };
  }

  private extractBearer(authorization?: string): string {
    if (!authorization) return '';
    const [scheme, token] = authorization.split(' ');
    if (scheme?.toLowerCase() !== 'bearer') return '';
    return token || '';
  }
}
