import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/**
 * Lo que manda la app de la dueña para enlazar su negocio con la nube: el id del negocio, su clave
 * de sincronización (la que calculan todos sus equipos) y el código y la licencia de ese equipo.
 */
export class LinkBusinessDto {
  @ApiProperty({ description: 'Id del negocio en las apps (ajuste business_id)' })
  @IsString()
  @IsNotEmpty()
  businessId!: string;

  @ApiProperty({ example: 'Colmado La Esquina' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @ApiProperty({ description: 'Clave de sincronización del negocio (SyncEngine.syncSecret)' })
  @IsString()
  @IsNotEmpty()
  syncSecret!: string;

  @ApiProperty({ example: 'CLM-XXXX-XXXX-XXXX-XXXX' })
  @IsString()
  @IsNotEmpty()
  deviceCode!: string;

  @ApiProperty({ description: 'Texto completo de la licencia (.lic) de ese equipo' })
  @IsString()
  @IsNotEmpty()
  license!: string;
}
