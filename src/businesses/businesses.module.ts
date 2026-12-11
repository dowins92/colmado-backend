import { Module } from '@nestjs/common';
import { BusinessesController } from './businesses.controller';
import { BusinessesService } from './businesses.service';
import { ReportsService } from './reports.service';

@Module({
  controllers: [BusinessesController],
  providers: [BusinessesService, ReportsService],
})
export class BusinessesModule {}
