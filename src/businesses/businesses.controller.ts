import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../auth/jwt.strategy';
import { BusinessesService } from './businesses.service';
import { LinkBusinessDto } from './dto/link-business.dto';
import { ReportsService } from './reports.service';

/** Período en milisegundos; por defecto, las últimas 24 horas. */
function period(from?: string, to?: string): [number, number] {
  const t = to !== undefined ? Number(to) : Date.now();
  const f = from !== undefined ? Number(from) : t - 24 * 3600 * 1000;
  if (!Number.isFinite(f) || !Number.isFinite(t) || f >= t) throw new BadRequestException('Período no válido (from y to en milisegundos, from < to)');
  return [f, t];
}

@ApiTags('Negocios')
@ApiBearerAuth()
@Controller('businesses')
export class BusinessesController {
  constructor(
    private readonly businesses: BusinessesService,
    private readonly reports: ReportsService,
  ) {}

  @Post('link')
  @ApiOperation({ summary: 'Enlazar un negocio de Colmado con esta cuenta (desde la app de la dueña)' })
  link(@Req() req: AuthRequest, @Body() dto: LinkBusinessDto) {
    return this.businesses.link(req.user.id, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Negocios de la cuenta' })
  list(@Req() req: AuthRequest) {
    return this.businesses.list(req.user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Negocio y sus equipos' })
  detail(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.businesses.detail(req.user.id, id);
  }

  @Get(':id/locations')
  @ApiOperation({ summary: 'Almacenes, áreas de venta y de elaboración' })
  async locations(@Req() req: AuthRequest, @Param('id') id: string) {
    await this.businesses.owned(req.user.id, id);
    return this.reports.locations(id);
  }

  @Get(':id/products')
  @ApiOperation({ summary: 'Productos con su existencia total' })
  async products(@Req() req: AuthRequest, @Param('id') id: string) {
    await this.businesses.owned(req.user.id, id);
    return this.reports.products(id);
  }

  @Get(':id/stock')
  @ApiOperation({ summary: 'Existencias por producto y ubicación' })
  @ApiQuery({ name: 'locationId', required: false })
  async stock(@Req() req: AuthRequest, @Param('id') id: string, @Query('locationId') locationId?: string) {
    await this.businesses.owned(req.user.id, id);
    return this.reports.stock(id, locationId);
  }

  @Get(':id/sales')
  @ApiOperation({ summary: 'Ventas del período' })
  @ApiQuery({ name: 'from', required: false, description: 'ms desde 1970' })
  @ApiQuery({ name: 'to', required: false, description: 'ms desde 1970' })
  @ApiQuery({ name: 'locationId', required: false })
  async sales(@Req() req: AuthRequest, @Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string, @Query('locationId') locationId?: string) {
    await this.businesses.owned(req.user.id, id);
    const [f, t] = period(from, to);
    return this.reports.sales(id, f, t, locationId);
  }

  @Get(':id/summary')
  @ApiOperation({ summary: 'Resumen del período: ventas, devoluciones, formas de pago, áreas y cajas abiertas' })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  async summary(@Req() req: AuthRequest, @Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string) {
    await this.businesses.owned(req.user.id, id);
    const [f, t] = period(from, to);
    return this.reports.summary(id, f, t);
  }

  @Get(':id/cash-sessions')
  @ApiOperation({ summary: 'Cajas y cierres del período' })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  async cashSessions(@Req() req: AuthRequest, @Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string) {
    await this.businesses.owned(req.user.id, id);
    const [f, t] = period(from, to);
    return this.reports.cashSessions(id, f, t);
  }
}
