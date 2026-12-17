import { Module } from '@nestjs/common';
import { BackupsService } from './backups.service';
import { CronController } from './cron.controller';

@Module({
  controllers: [CronController],
  providers: [BackupsService],
  exports: [BackupsService],
})
export class BackupsModule {}
