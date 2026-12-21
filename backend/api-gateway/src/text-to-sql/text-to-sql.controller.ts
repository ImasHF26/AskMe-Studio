import { Body, Controller, Delete, Get, Headers, HttpException, Logger, Param, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AppService } from '../app.service';
import { ExecuteQueryDto, GenerateQueryDto, SaveChatSessionDto } from './dto/text-to-sql.dto';
import type { StepEvent } from '../copilot/pipeline/graph';

/** Réponse HTTP minimale utilisée pour le flux SSE (Express, sans dépendre de ses types). */
interface SseResponse {
  status(code: number): unknown;
  setHeader(name: string, value: string): unknown;
  write(chunk: string): unknown;
  end(): unknown;
  flushHeaders?(): unknown;
}

@ApiTags('Copilot & Text-to-SQL')
@ApiBearerAuth()
@Controller()
export class TextToSqlController {
  private readonly logger = new Logger(TextToSqlController.name);

  constructor(private readonly appService: AppService) {}

  @Get('/api/v1/copilot/providers')
  @ApiOperation({ summary: 'Récupérer les modèles configurés pour le Copilot' })
  async getProviderConfiguration(@Headers('authorization') authorization: string | undefined) {
    this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.textToSql.getPublicModelConfiguration();
  }

  @Post('/api/v1/copilot/query/generate')
  @ApiOperation({ summary: 'Générer une requête SQL sécurisée et validée à partir d’une question en langage naturel' })
  @ApiHeader({ name: 'x-session-id', required: false, description: 'ID de session conversationnelle' })
  @ApiResponse({ status: 200, description: 'Requête SQL générée avec plan d’exécution et provenance' })
  async generate(
    @Headers('authorization') authorization: string | undefined,
    @Headers('x-session-id') sessionHeader: string | undefined,
    @Body() body: GenerateQueryDto
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.generateQuery(
      user,
      body.question,
      body.datasourceId,
      body.textToSqlProvider,
      body.sessionId || sessionHeader,
      body.dashboardId
    );
  }

  @Post('/api/v1/copilot/query/execute')
  @ApiOperation({ summary: 'Exécuter une requête SQL analytique bornée avec narratif et inférence de graphique' })
  @ApiHeader({ name: 'x-session-id', required: false, description: 'ID de session conversationnelle' })
  @ApiResponse({ status: 200, description: 'Données tabulaires, narratif exécutif et type de visualisation recommandé' })
  async execute(
    @Headers('authorization') authorization: string | undefined,
    @Headers('x-session-id') sessionHeader: string | undefined,
    @Body() body: ExecuteQueryDto
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.executeQuery(
      user,
      body.question,
      body.sql,
      body.datasourceId,
      body.sessionId || sessionHeader,
      body.dashboardId
    );
  }

  @Post('/api/v1/copilot/query/generate/stream')
  @ApiOperation({ summary: 'Générer une requête en diffusant les étapes du pipeline (Server-Sent Events : step, result, error)' })
  async generateStream(
    @Headers('authorization') authorization: string | undefined,
    @Headers('x-session-id') sessionHeader: string | undefined,
    @Body() body: GenerateQueryDto,
    @Res() res: SseResponse
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    await this.streamSteps(res, (onStep) =>
      this.appService.generateQuery(
        user,
        body.question,
        body.datasourceId,
        body.textToSqlProvider,
        body.sessionId || sessionHeader,
        body.dashboardId,
        onStep
      )
    );
  }

  @Post('/api/v1/copilot/query/execute/stream')
  @ApiOperation({ summary: 'Exécuter une requête en diffusant les étapes du pipeline (Server-Sent Events : step, result, error)' })
  async executeStream(
    @Headers('authorization') authorization: string | undefined,
    @Headers('x-session-id') sessionHeader: string | undefined,
    @Body() body: ExecuteQueryDto,
    @Res() res: SseResponse
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    await this.streamSteps(res, (onStep) =>
      this.appService.executeQuery(user, body.question, body.sql, body.datasourceId, body.sessionId || sessionHeader, body.dashboardId, onStep)
    );
  }

  /** Un événement `step` par nœud du pipeline, puis `result` (ou `error`). L'authentification a lieu avant l'ouverture du flux. */
  private async streamSteps(res: SseResponse, run: (onStep: (event: StepEvent) => void) => Promise<unknown>) {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
      send('result', await run((step) => send('step', step)));
    } catch (error) {
      // Le filtre d'exceptions de Nest ne voit pas cette erreur : les en-têtes sont déjà partis.
      if (!(error instanceof HttpException)) this.logger.error(error instanceof Error ? error.stack || error.message : String(error));
      send('error', {
        status: error instanceof HttpException ? error.getStatus() : 500,
        message: error instanceof HttpException ? error.message : 'Erreur interne pendant le traitement de la question.'
      });
    }
    res.end();
  }

  @Get('/api/v1/query/history')
  @ApiOperation({ summary: 'Consulter l’historique des requêtes exécutées par l’utilisateur' })
  async history(@Headers('authorization') authorization: string | undefined) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.listQueryHistory(user.id);
  }

  @Get('/api/v1/copilot/sessions')
  @ApiOperation({ summary: 'Lister les sessions de chat de l’utilisateur' })
  async listSessions(@Headers('authorization') authorization: string | undefined) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.listChatSessions(user.id);
  }

  @Get('/api/v1/copilot/sessions/:sessionId')
  @ApiOperation({ summary: 'Récupérer le détail d’une session de chat avec ses messages' })
  async getSession(
    @Headers('authorization') authorization: string | undefined,
    @Param('sessionId') sessionId: string
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.getChatSession(user.id, sessionId);
  }

  @Post('/api/v1/copilot/sessions')
  @ApiOperation({ summary: 'Sauvegarder ou mettre à jour une session de chat' })
  async saveSession(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: SaveChatSessionDto
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.saveChatSession(user.id, body);
  }

  @Delete('/api/v1/copilot/sessions/:sessionId')
  @ApiOperation({ summary: 'Supprimer une session de chat' })
  async deleteSession(
    @Headers('authorization') authorization: string | undefined,
    @Param('sessionId') sessionId: string
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return { success: await this.appService.deleteChatSession(user.id, sessionId) };
  }

  private extractBearer(authorization?: string): string {
    if (!authorization) return '';
    const [scheme, token] = authorization.split(' ');
    if (scheme?.toLowerCase() !== 'bearer') return '';
    return token || '';
  }
}
