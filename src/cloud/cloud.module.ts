import { Module } from '@nestjs/common';
import { BackupsModule } from '../backups/backups.module';
import { BusinessesModule } from '../businesses/businesses.module';
import { AdminController } from './admin.controller';
import { BackupsController } from './backups.controller';
import { CatalogController } from './catalog.controller';
import { CloudService } from './cloud.service';
import { ReportsController } from './reports.controller';
import { SalesController } from './sales.controller';
import { StaffController } from './staff.controller';
import { WarehouseController } from './warehouse.controller';

/** El negocio desde la web: operar y consultar todo lo que hacen las apps, y la salva. */
@Module({
  imports: [BusinessesModule, BackupsModule],
  controllers: [CatalogController, WarehouseController, SalesController, AdminController, ReportsController, BackupsController, StaffController],
  providers: [CloudService],
})
export class CloudModule {}
