import { Module } from '@nestjs/common';
import { ApiGatewayCoreModule } from '../common/api-gateway-core.module';
import { LlmController } from './llm.controller';

@Module({
  imports: [ApiGatewayCoreModule],
  controllers: [LlmController]
})
export class LlmModule {}
