import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Put,
  UploadedFile,
  UseInterceptors
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { AppService } from '../app.service';
import { DatasourceManagerService } from './datasource-manager.service';
import { ENGINE_CATALOG } from '../connectors/catalog';
import { CreateDatasourceDto, UpdateDatasourceDto } from './dto/datasource.dto';
import {
  FileImportService,
  fileUploadMaxBytes,
  type ImportOptions,
  type UploadedImportFile
} from './file-import/file-import.service';

const uploadOptions = { dest: tmpdir(), limits: { fileSize: fileUploadMaxBytes(), files: 1 } };

/** Options d'import envoyées en multipart (chaînes) : séparateur (`,` `;` `tab` `|`) et ligne d'en-tête. */
function importOptions(body: Record<string, unknown> = {}): ImportOptions {
  const raw = String(body.delimiter ?? '').trim();
  const delimiter = raw === 'tab' || raw === '\\t' ? '\t' : raw || undefined;
  return { delimiter, header: String(body.header ?? 'true') !== 'false' };
}

@ApiTags('Sources de Données & Datasets')
@ApiBearerAuth()
@Controller()
export class DatasourcesController {
  constructor(
    private readonly appService: AppService,
    private readonly datasourceManager: DatasourceManagerService,
    private readonly fileImports: FileImportService
  ) {}

  @Get('/api/v1/datasources')
  @ApiOperation({ summary: 'Lister les sources de données configurées pour l’utilisateur' })
  @ApiResponse({ status: 200, description: 'Liste des sources de données' })
  async datasources(@Headers('authorization') authorization?: string) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.listDatasources(user);
  }

  @Get('/api/v1/datasources/engines')
  @ApiOperation({ summary: 'Catalogue des types de source (libellés, mode, champs du formulaire)' })
  engines(@Headers('authorization') authorization?: string) {
    this.appService.requireAuthUser(this.extractBearer(authorization));
    return ENGINE_CATALOG;
  }

  @Get('/api/v1/datasources/:id')
  @ApiOperation({ summary: 'Récupérer les détails d’une source de données par son identifiant' })
  @ApiResponse({ status: 200, description: 'Détails de la source' })
  @ApiResponse({ status: 403, description: 'Source non trouvée ou non autorisée' })
  async getDatasource(
    @Headers('authorization') authorization: string | undefined,
    @Param('id') id: string
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.getDatasource(user, id);
  }

  @Post('/api/v1/datasources')
  @ApiOperation({ summary: 'Enregistrer une nouvelle source de données avec chiffrement des secrets' })
  @ApiResponse({ status: 201, description: 'Source créée avec succès' })
  @ApiResponse({ status: 400, description: 'Paramètres invalides' })
  async createDatasource(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: CreateDatasourceDto
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.createDatasource(user, body);
  }

  @Post('/api/v1/datasources/files')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Déposer un fichier CSV ou XLSX : crée la source et importe ses données (rapport en retour)' })
  @ApiResponse({ status: 201, description: 'Source créée, rapport d’import' })
  @ApiResponse({ status: 400, description: 'Fichier refusé (format, signature, limites)' })
  @ApiResponse({ status: 413, description: 'Fichier trop volumineux' })
  async importFile(
    @Headers('authorization') authorization: string | undefined,
    @UploadedFile() file: UploadedImportFile | undefined,
    @Body() body: Record<string, unknown>
  ) {
    try {
      const user = this.appService.requireAuthUser(this.extractBearer(authorization));
      this.datasourceManager.assertRole(user.role, ['Admin', 'Analyst']);
      if (!file) throw new BadRequestException('Aucun fichier reçu (champ « file »).');
      return await this.fileImports.importNewFile(user, file, importOptions(body), String(body?.name ?? ''));
    } finally {
      if (file) await unlink(file.path).catch(() => undefined);
    }
  }

  @Post('/api/v1/datasources/:id/files')
  @UseInterceptors(FileInterceptor('file', uploadOptions))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Déposer une nouvelle version du fichier d’une source importée' })
  @ApiResponse({ status: 201, description: 'Données remplacées, rapport d’import' })
  async replaceFile(
    @Headers('authorization') authorization: string | undefined,
    @Param('id') id: string,
    @UploadedFile() file: UploadedImportFile | undefined,
    @Body() body: Record<string, unknown>
  ) {
    try {
      const user = this.appService.requireAuthUser(this.extractBearer(authorization));
      this.datasourceManager.assertRole(user.role, ['Admin', 'Analyst']);
      await this.datasourceManager.assertDatasourceOwnership(user.id, id);
      if (!file) throw new BadRequestException('Aucun fichier reçu (champ « file »).');
      return await this.fileImports.replaceFile(user, id, file, importOptions(body));
    } finally {
      if (file) await unlink(file.path).catch(() => undefined);
    }
  }

  @Get('/api/v1/datasources/:id/imports')
  @ApiOperation({ summary: 'Historique des imports d’une source de fichier (dernier rapport en tête)' })
  async listImports(@Headers('authorization') authorization: string | undefined, @Param('id') id: string) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    await this.datasourceManager.assertDatasourceOwnership(user.id, id);
    return this.fileImports.listImports(user.id, id);
  }

  @Put('/api/v1/datasources/:id')
  @ApiOperation({ summary: 'Mettre à jour les paramètres d’une source de données' })
  @ApiResponse({ status: 200, description: 'Source mise à jour avec succès' })
  @ApiResponse({ status: 400, description: 'Paramètres invalides' })
  @ApiResponse({ status: 403, description: 'Non autorisé' })
  async updateDatasource(
    @Headers('authorization') authorization: string | undefined,
    @Param('id') id: string,
    @Body() body: UpdateDatasourceDto
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.updateDatasource(user, id, body);
  }

  @Delete('/api/v1/datasources/:id')
  @ApiOperation({ summary: 'Supprimer une source de données et purger en cascade sa couche sémantique' })
  @ApiResponse({ status: 200, description: 'Source et sémantique supprimées avec succès' })
  @ApiResponse({ status: 403, description: 'Non autorisé' })
  async deleteDatasource(
    @Headers('authorization') authorization: string | undefined,
    @Param('id') id: string
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.deleteDatasource(user, id);
  }

  @Post('/api/v1/datasources/test')
  @ApiOperation({ summary: 'Tester la connectivité réseau avec les paramètres fournis' })
  @ApiResponse({ status: 200, description: 'Résultat du test de connexion' })
  async testDatasource(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: CreateDatasourceDto
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.testDatasourceConnection(user, body);
  }

  @Post('/api/v1/datasources/schemas')
  @ApiOperation({ summary: 'Introspecter les schémas disponibles dans la base de données cible' })
  @ApiResponse({ status: 200, description: 'Liste des schémas découverts' })
  async datasourceSchemas(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: CreateDatasourceDto
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.listDatasourceSchemas(user, body);
  }

  @Get('/api/v1/datasets/:datasourceId/tables')
  async datasetTables(
    @Headers('authorization') authorization: string | undefined,
    @Param('datasourceId') datasourceId: string
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.listDatasetTables(user, datasourceId);
  }

  @Get('/api/v1/datasets/:datasourceId/tables/:tableName/columns')
  async datasetColumns(
    @Headers('authorization') authorization: string | undefined,
    @Param('datasourceId') datasourceId: string,
    @Param('tableName') tableName: string
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.getDatasetColumns(user, datasourceId, tableName);
  }

  @Get('/api/v1/datasets/:datasourceId/tables/:tableName/profile')
  async datasetProfile(
    @Headers('authorization') authorization: string | undefined,
    @Param('datasourceId') datasourceId: string,
    @Param('tableName') tableName: string
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.getDatasetProfile(user, datasourceId, tableName);
  }

  @Get('/api/v1/datasets/:datasourceId/tables/:tableName/preview')
  async datasetPreview(
    @Headers('authorization') authorization: string | undefined,
    @Param('datasourceId') datasourceId: string,
    @Param('tableName') tableName: string
  ) {
    const user = this.appService.requireAuthUser(this.extractBearer(authorization));
    return this.appService.getDatasetPreview(user, datasourceId, tableName, 20);
  }

  private extractBearer(authorization?: string): string {
    if (!authorization) return '';
    const [scheme, token] = authorization.split(' ');
    if (scheme?.toLowerCase() !== 'bearer') return '';
    return token || '';
  }
}
