import { Module } from '@nestjs/common';
import { ApiGatewayCoreModule } from '../common/api-gateway-core.module';
import { AIMonitoringService } from './ai-monitoring.service';
import { AIMonitoringController } from './ai-monitoring.controller';

@Module({
  imports: [ApiGatewayCoreModule],
  controllers: [AIMonitoringController],
  providers: [AIMonitoringService],
  exports: [AIMonitoringService]
})
export class AIMonitoringModule {}
