import { Module } from '@nestjs/common';
import { AppService } from '../app.service';
import { AuthService } from '../auth/auth.service';
import { ConversationModule } from '../conversation/conversation.module';
import { MongoHistoryModule } from '../history/mongo-history.module';
import { DatasourceConnectionService } from '../datasources/datasource-connection.service';
import { DatasourceManagerService } from '../datasources/datasource-manager.service';
import { FileImportService } from '../datasources/file-import/file-import.service';
import { SemanticVectorService } from '../semantic-layer/semantic-vector.service';
import { SemanticModelingService } from '../semantic-layer/semantic-modeling.service';
import { SqlSecurityGuardService } from '../copilot/sql-security-guard.service';
import { QueryExecutionService } from '../copilot/query-execution.service';
import { StatisticalForecastService } from '../copilot/statistical-forecast.service';
import { TextToSqlGeneratorService } from '../copilot/text-to-sql-generator.service';
import { DatasourceCryptoService } from './crypto/datasource-crypto.service';
import { DatabaseService } from './database/database.service';
import { AIMonitoringService } from '../monitoring/ai-monitoring.service';
import { ApprovedQueryService } from '../copilot/approved-query.service';
import { SemanticQueryCacheService } from '../copilot/semantic-query-cache.service';
import { LlmRegistryService } from '../llm/llm-registry.service';
import { MongoHistoryService } from '../history/mongo-history.service';

@Module({
  imports: [ConversationModule, MongoHistoryModule],
  providers: [
    AppService,
    AuthService,
    DatasourceManagerService,
    SemanticVectorService,
    SemanticModelingService,
    SqlSecurityGuardService,
    QueryExecutionService,
    StatisticalForecastService,
    TextToSqlGeneratorService,
    DatabaseService,
    DatasourceCryptoService,
    DatasourceConnectionService,
    FileImportService,
    AIMonitoringService,
    ApprovedQueryService,
    LlmRegistryService,
    MongoHistoryService,
    SemanticQueryCacheService
  ],
  exports: [
    AppService,
    AuthService,
    DatasourceManagerService,
    SemanticVectorService,
    SemanticModelingService,
    SqlSecurityGuardService,
    QueryExecutionService,
    StatisticalForecastService,
    TextToSqlGeneratorService,
    DatabaseService,
    DatasourceCryptoService,
    DatasourceConnectionService,
    FileImportService,
    AIMonitoringService,
    ApprovedQueryService,
    LlmRegistryService,
    MongoHistoryService,
    SemanticQueryCacheService
  ]
})
export class ApiGatewayCoreModule {}
