import { Module } from '@nestjs/common';
import { MongoHistoryService } from './mongo-history.service';

@Module({
  providers: [MongoHistoryService],
  exports: [MongoHistoryService]
})
export class MongoHistoryModule {}
