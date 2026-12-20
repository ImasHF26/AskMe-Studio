import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/auth.guard';
import { LLM_PURPOSES, LlmRegistryService, type LlmPurpose } from './llm-registry.service';
import { LlmModelDto, LlmProviderDto, SetDefaultModelDto } from './llm.dto';

@ApiTags('Modèles IA')
@ApiBearerAuth()
@Controller('/api/v1/llm')
export class LlmController {
  constructor(private readonly registry: LlmRegistryService) {}

  @Get('/models')
  @ApiOperation({ summary: 'Modèles disponibles pour un usage (listes déroulantes)' })
  publicModels(@Query('purpose') purpose?: string) {
    const safePurpose: LlmPurpose = LLM_PURPOSES.includes(purpose as LlmPurpose) ? (purpose as LlmPurpose) : 'sql';
    return this.registry.publicModels(safePurpose);
  }

  @Roles('Admin')
  @Get('/admin/providers')
  @ApiOperation({ summary: 'Fournisseurs (clés masquées) et état' })
  providers() {
    return this.registry.listProviders();
  }

  @Roles('Admin')
  @Post('/admin/providers')
  createProvider(@Body() body: LlmProviderDto) {
    return this.registry.createProvider(body);
  }

  @Roles('Admin')
  @Patch('/admin/providers/:id')
  updateProvider(@Param('id') id: string, @Body() body: LlmProviderDto) {
    return this.registry.updateProvider(id, body);
  }

  @Roles('Admin')
  @Delete('/admin/providers/:id')
  deleteProvider(@Param('id') id: string) {
    return this.registry.deleteProvider(id);
  }

  @Roles('Admin')
  @Post('/admin/providers/:id/test')
  @ApiOperation({ summary: 'Tester l’URL et la clé (liste des modèles du fournisseur)' })
  testProvider(@Param('id') id: string) {
    return this.registry.testProvider(id);
  }

  @Roles('Admin')
  @Get('/admin/providers/:id/remote-models')
  @ApiOperation({ summary: 'Modèles réellement proposés par le fournisseur (/models ou /api/tags)' })
  remoteModels(@Param('id') id: string) {
    return this.registry.remoteModels(id);
  }

  @Roles('Admin')
  @Get('/admin/models')
  models() {
    return this.registry.listModels();
  }

  @Roles('Admin')
  @Post('/admin/models')
  createModel(@Body() body: LlmModelDto) {
    return this.registry.createModel(body);
  }

  @Roles('Admin')
  @Patch('/admin/models/:id')
  updateModel(@Param('id') id: string, @Body() body: LlmModelDto) {
    return this.registry.updateModel(id, body);
  }

  @Roles('Admin')
  @Post('/admin/models/:id/default')
  @ApiOperation({ summary: 'Définir le modèle par défaut d’un usage' })
  setDefault(@Param('id') id: string, @Body() body: SetDefaultModelDto) {
    return this.registry.setDefault(id, body.purpose);
  }

  @Roles('Admin')
  @Delete('/admin/models/:id')
  deleteModel(@Param('id') id: string) {
    return this.registry.deleteModel(id);
  }
}
