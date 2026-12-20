import { Module } from '@nestjs/common';
import { ApiGatewayCoreModule } from '../common/api-gateway-core.module';
import { AuthController } from './auth.controller';
import { LoginRateLimiter } from './auth.guard';

@Module({
  imports: [ApiGatewayCoreModule],
  controllers: [AuthController],
  providers: [LoginRateLimiter]
})
export class AuthModule {}
