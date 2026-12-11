import { Controller, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../auth/public.decorator';
import { SyncService } from './sync.service';

@ApiTags('Sincronización (equipos)')
@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  /**
   * Punto de encuentro de los equipos de un negocio. El cuerpo es un mensaje cifrado con la clave del
   * negocio (IV + AES-256-GCM), igual que en la sincronización por Wi-Fi; la respuesta también.
   */
  @Public()
  @Post(':businessId/:op')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mensaje de sincronización cifrado (hello, join, sync, wait)' })
  @ApiConsumes('application/octet-stream')
  @ApiBody({ schema: { type: 'string', format: 'binary' } })
  async handle(@Param('businessId') businessId: string, @Param('op') op: string, @Req() req: Request, @Res() res: Response) {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const answer = await this.sync.handle(businessId, op, body);
    res.type('application/octet-stream').send(answer);
  }
}
