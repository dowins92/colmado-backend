import { Global, Module } from '@nestjs/common';
import { Db } from './db';

/** La base única de PostgreSQL con las tablas de Colmado de todos los negocios. */
@Global()
@Module({
  providers: [Db],
  exports: [Db],
})
export class DataModule {}
