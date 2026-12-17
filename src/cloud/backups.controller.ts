import { Controller, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import { gzipSync } from 'zlib';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthRequest } from '../auth/jwt.strategy';
import { BackupsService } from '../backups/backups.service';
import { BusinessesService } from '../businesses/businesses.service';

@ApiTags('Salva')
@ApiBearerAuth()
@Controller('businesses/:id/backups')
export class BackupsController {
  constructor(
    private readonly backups: BackupsService,
    private readonly businesses: BusinessesService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Copias guardadas del negocio (diarias y manuales)' })
  async list(@Req() r: AuthRequest, @Param('id') id: string) {
    await this.businesses.owned(r.user.id, id);
    return (await this.backups.list(id)).map((b) => ({ id: b.id, at: b.createdAt, atMs: b.createdAt.getTime(), rows: b.rows, bytes: b.bytes, kind: b.kind, seq: Number(b.seq) }));
  }

  @Post()
  @ApiOperation({ summary: 'Hacer una copia ahora' })
  async create(@Req() r: AuthRequest, @Param('id') id: string) {
    await this.businesses.owned(r.user.id, id);
    const b = await this.backups.snapshot(id, 'manual');
    if (!b) return { created: false, message: 'Todavía no hay datos de este negocio en la nube' };
    return { created: true, id: b.id, at: b.createdAt, rows: b.rows, bytes: b.bytes };
  }

  @Get(':backupId/download')
  @ApiOperation({ summary: 'Descargar la copia (.json.gz, el formato de la sincronización de Colmado)' })
  async download(@Req() r: AuthRequest, @Param('id') id: string, @Param('backupId') backupId: string, @Res() res: Response) {
    await this.businesses.owned(r.user.id, id);
    const f = await this.backups.file(id, backupId);
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    res.send(f.data);
  }

  @Get(':backupId/rows')
  @ApiOperation({ summary: 'Una página de la copia (para recuperar un equipo por partes): { changes, total, next } comprimido con gzip' })
  async rows(@Req() r: AuthRequest, @Param('id') id: string, @Param('backupId') backupId: string, @Query('offset') offset: string, @Query('limit') limit: string, @Res() res: Response) {
    await this.businesses.owned(r.user.id, id);
    const page = await this.backups.page(id, backupId, Number(offset ?? 0), Number(limit ?? 3000));
    res.setHeader('Content-Type', 'application/gzip');
    res.send(gzipSync(Buffer.from(JSON.stringify(page), 'utf8')));
  }
}
