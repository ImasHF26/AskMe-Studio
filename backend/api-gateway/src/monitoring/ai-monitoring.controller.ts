import { Controller, Get, Post, Body, Headers, Query, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AppService } from '../app.service';
import { AIMonitoringService } from './ai-monitoring.service';

@ApiTags('AI Monitoring')
@ApiBearerAuth()
@Controller('/api/v1/monitoring')
export class AIMonitoringController {
  constructor(
    private readonly appService: AppService,
    private readonly monitoringService: AIMonitoringService
  ) {}

  @Get('/overview')
  @ApiOperation({ summary: 'Récupérer les KPI globaux de monitoring IA' })
  async getOverview(
    @Headers('authorization') authorization: string | undefined,
    @Query('period') period: string | undefined
  ) {
    this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.monitoringService.getOverview(period || '7d');
  }

  @Get('/llm-analytics')
  @ApiOperation({ summary: 'Récupérer les analyses de consommation LLM' })
  async getLlmAnalytics(
    @Headers('authorization') authorization: string | undefined,
    @Query('period') period: string | undefined
  ) {
    this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.monitoringService.getLlmAnalytics(period || '7d');
  }

  @Get('/query-analytics')
  @ApiOperation({ summary: 'Récupérer la fiabilité Text-to-SQL' })
  async getQueryAnalytics(
    @Headers('authorization') authorization: string | undefined,
    @Query('period') period: string | undefined
  ) {
    this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.monitoringService.getQueryAnalytics(period || '7d');
  }

  @Get('/feedback')
  @ApiOperation({ summary: 'Récupérer les statistiques de satisfaction et feedback' })
  async getFeedback(
    @Headers('authorization') authorization: string | undefined,
    @Query('period') period: string | undefined
  ) {
    this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.monitoringService.getFeedbackAnalytics(period || '7d');
  }

  @Get('/history')
  @ApiOperation({ summary: 'Consulter l’historique des traces de monitoring IA' })
  async getHistory(
    @Headers('authorization') authorization: string | undefined,
    @Query('period') period: string | undefined,
    @Query('limit') limit: string | undefined
  ) {
    this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.monitoringService.getHistory(period || '7d', limit ? Number(limit) : 50);
  }

  @Post('/feedback')
  @ApiOperation({ summary: 'Soumettre un feedback utilisateur sur une interaction (pouce haut / pouce bas)' })
  async recordFeedback(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: { traceId: string; score: number }
  ) {
    this.appService.requireAuthUser(this.extractBearer(authorization));
    await this.monitoringService.recordUserFeedback(body.traceId, body.score);
    return { success: true };
  }

  private extractBearer(authorization?: string): string {
    if (!authorization) return '';
    const [scheme, token] = authorization.split(' ');
    if (scheme?.toLowerCase() !== 'bearer') return '';
    return token || '';
  }
}
