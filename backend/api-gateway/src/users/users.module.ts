import { Module } from '@nestjs/common';
import { ApiGatewayCoreModule } from '../common/api-gateway-core.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [ApiGatewayCoreModule],
  controllers: [UsersController],
  providers: [UsersService]
})
export class UsersModule {}
