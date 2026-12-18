import { Body as B, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../auth/jwt.strategy';
import * as p from '../domain/production';
import { DomainError } from '../data/db';
import * as rep from '../domain/reports';
import { CloudService, period, todayIso } from './cloud.service';
import type { Body } from './cloud.service';

@ApiTags('Consultas')
@ApiBearerAuth()
@Controller('businesses/:id')
export class ReportsController {
  constructor(private readonly cloud: CloudService) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'Panel de inicio: ventas del período, cajas abiertas, inventario, deudas y alertas' })
  dashboard(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    const [f, t] = period(q.from, q.to);
    return this.cloud.read(r.user.id, id, (repo) => rep.dashboard(repo, f, t, q.today ?? todayIso()));
  }

  @Get('stock')
  @ApiOperation({ summary: 'Inventario por ubicación (locationId opcional)' })
  stock(@Req() r: AuthRequest, @Param('id') id: string, @Query('locationId') locationId?: string) {
    return this.cloud.read(r.user.id, id, (repo) => rep.inventory(repo, locationId));
  }

  @Get('kardex')
  @ApiOperation({ summary: 'Kardex { productId, locationId }' })
  kardex(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    return this.cloud.read(r.user.id, id, (repo) => rep.kardex(repo, q.productId, q.locationId, Number(q.limit ?? 200)));
  }

  @Get('product-history')
  @ApiOperation({ summary: 'Historial de un producto en un área { productId, locationId, from, to } (sin productId: los productos movidos en el área)' })
  productHistory(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    return this.cloud.read(r.user.id, id, async (repo) => {
      if (!q.productId) return rep.productsOfArea(repo, q.locationId);
      const h = await rep.productHistory(repo, q.productId, q.locationId, Number(q.from ?? 0), Number(q.to ?? Date.now() + 1));
      if (!h) throw new DomainError('El producto no existe');
      return h;
    });
  }

  @Get('reports/period')
  @ApiOperation({ summary: 'Reporte del período: ventas, ganancia bruta, entradas, salidas, pérdidas, más y menos vendidos' })
  periodReport(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    const [f, t] = period(q.from, q.to);
    return this.cloud.read(r.user.id, id, (repo) => rep.period(repo, f, t));
  }

  @Get('alerts')
  @ApiOperation({ summary: 'Alertas: mínimos, agotados, margen bajo, pendientes y vencimientos' })
  alerts(@Req() r: AuthRequest, @Param('id') id: string, @Query('today') today?: string) {
    return this.cloud.read(r.user.id, id, (repo) => rep.alerts(repo, today ?? todayIso()));
  }

  @Get('cash-sessions/:sessionId/exits')
  @ApiOperation({ summary: 'Salidas del área en el turno sin venderse (mermas, ajustes, envíos…)' })
  exits(@Req() r: AuthRequest, @Param('id') id: string, @Param('sessionId') sid: string) {
    return this.cloud.read(r.user.id, id, (repo) => rep.shiftExits(repo, sid));
  }

  @Get('cash-sessions/:sessionId/ipv')
  @ApiOperation({ summary: 'IPV del turno' })
  ipv(@Req() r: AuthRequest, @Param('id') id: string, @Param('sessionId') sid: string) {
    return this.cloud.read(r.user.id, id, (repo) => rep.ipv(repo, sid));
  }

  // ------------------------------------------------------------ Elaboración

  @Get('recipes')
  @ApiOperation({ summary: 'Fichas de costo' })
  recipes(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => p.listRecipes(repo));
  }

  @Get('recipes/:recipeId')
  recipe(@Req() r: AuthRequest, @Param('id') id: string, @Param('recipeId') rid: string) {
    return this.cloud.read(r.user.id, id, (repo) => p.recipe(repo, rid));
  }

  @Post('recipes')
  @ApiOperation({ summary: 'Guardar ficha { productId, yieldMilli, laborCents, energyCents, otherCents, marginBp, notes, items: [{ productId, qtyMilli }] }' })
  saveRecipe(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, async (repo, admin) => p.recipe(repo, await p.saveRecipe(repo, b as p.RecipeInput, admin)));
  }

  @Put('recipes/:recipeId')
  updateRecipe(@Req() r: AuthRequest, @Param('id') id: string, @Param('recipeId') rid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, async (repo, admin) => p.recipe(repo, await p.saveRecipe(repo, b as p.RecipeInput, admin, rid)));
  }

  @Delete('recipes/:recipeId')
  removeRecipe(@Req() r: AuthRequest, @Param('id') id: string, @Param('recipeId') rid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => p.removeRecipe(repo, rid, admin));
  }

  @Post('recipes/:recipeId/apply-price')
  @ApiOperation({ summary: 'Poner el precio sugerido por la ficha' })
  applyPrice(@Req() r: AuthRequest, @Param('id') id: string, @Param('recipeId') rid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => p.applyRecipePrice(repo, rid, admin));
  }

  @Get('recipes/:recipeId/needs')
  @ApiOperation({ summary: 'Lo que pide producir { qtyMilli, locationId }' })
  needs(@Req() r: AuthRequest, @Param('id') id: string, @Param('recipeId') rid: string, @Query() q: Body) {
    return this.cloud.read(r.user.id, id, (repo) => p.needs(repo, rid, Number(q.qtyMilli), q.locationId));
  }

  @Post('recipes/:recipeId/produce')
  @ApiOperation({ summary: 'Registrar producción { locationId, qtyMilli, consumed: { productId: qtyMilli }, notes }' })
  produce(@Req() r: AuthRequest, @Param('id') id: string, @Param('recipeId') rid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => p.produce(repo, rid, b.locationId, Number(b.qtyMilli), b.consumed ?? {}, admin, b.notes));
  }

  @Post('production/send')
  @ApiOperation({ summary: 'Enviar lo elaborado a un área de venta { fromLocationId, toLocationId, lines }' })
  send(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => p.sendToSale(repo, b.fromLocationId, b.toLocationId, b.lines ?? [], admin, b.notes));
  }

  @Get('production')
  @ApiOperation({ summary: 'Producciones y consumo del período' })
  production(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    const [f, t] = period(q.from, q.to);
    return this.cloud.read(r.user.id, id, (repo) => p.productionReport(repo, f, t));
  }
}
