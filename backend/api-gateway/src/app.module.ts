import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './auth/auth.guard';
import { UsersModule } from './users/users.module';
import { LlmModule } from './llm/llm.module';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { ApiGatewayCoreModule } from './common/api-gateway-core.module';
import { DashboardsModule } from './dashboards/dashboards.module';
import { DatasourcesModule } from './datasources/datasources.module';
import { SemanticLayerModule } from './semantic-layer/semantic-layer.module';
import { TextToSqlModule } from './text-to-sql/text-to-sql.module';
import { AIMonitoringModule } from './monitoring/ai-monitoring.module';

@Module({
  imports: [
    ApiGatewayCoreModule,
    AuthModule,
    DatasourcesModule,
    SemanticLayerModule,
    DashboardsModule,
    TextToSqlModule,
    AIMonitoringModule,
    UsersModule,
    LlmModule
  ],
  controllers: [AppController],
  // Toutes les routes exigent un JWT, sauf celles marquées @Public().
  providers: [{ provide: APP_GUARD, useClass: JwtAuthGuard }]
})
export class AppModule {}
