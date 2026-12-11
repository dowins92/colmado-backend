import { Module } from '@nestjs/common';
import { BackupsModule } from '../backups/backups.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

@Module({
  imports: [BackupsModule],
  controllers: [SyncController],
  providers: [SyncService],
})
export class SyncModule {}
