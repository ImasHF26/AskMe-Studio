import { Module } from '@nestjs/common';
import { ApiGatewayCoreModule } from '../common/api-gateway-core.module';
import { AIMonitoringController } from './ai-monitoring.controller';

@Module({
  imports: [ApiGatewayCoreModule],
  controllers: [AIMonitoringController]
})
export class AIMonitoringModule {}
