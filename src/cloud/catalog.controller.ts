import { Body as B, Controller, Delete, Get, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../auth/jwt.strategy';
import * as c from '../domain/catalog';
import { CloudService } from './cloud.service';
import type { Body } from './cloud.service';

const product = (b: Body): c.ProductInput => ({
  name: b.name, categoryId: b.categoryId ?? null, unitId: b.unitId, barcode: b.barcode ?? null, costCents: Number(b.costCents ?? 0),
  priceCents: Number(b.priceCents ?? 0), minStockMilli: Number(b.minStockMilli ?? 0), favorite: !!b.favorite, art: b.art ?? null,
});

@ApiTags('Catálogo')
@ApiBearerAuth()
@Controller('businesses/:id')
export class CatalogController {
  constructor(private readonly cloud: CloudService) {}

  @Get('products')
  @ApiOperation({ summary: 'Productos con categoría, unidad y existencia total (activos primero)' })
  products(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => c.listProducts(repo));
  }

  @Post('products')
  @ApiOperation({ summary: 'Crear producto (sin existencias: entran con una entrada)' })
  createProduct(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.createProduct(repo, product(b), admin));
  }

  @Post('products/import')
  @ApiOperation({ summary: 'Importar productos de un Excel { items: [{ name, category, costCents, priceCents }] }' })
  importProducts(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.importProducts(repo, b.items ?? [], admin));
  }

  @Put('products/:productId')
  @ApiOperation({ summary: 'Cambiar producto' })
  updateProduct(@Req() r: AuthRequest, @Param('id') id: string, @Param('productId') pid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.updateProduct(repo, pid, product(b), admin));
  }

  @Patch('products/:productId/active')
  @ApiOperation({ summary: 'Activar o desactivar producto { active }' })
  setActive(@Req() r: AuthRequest, @Param('id') id: string, @Param('productId') pid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.setProductActive(repo, pid, !!b.active, admin));
  }

  @Patch('products/:productId/price')
  @ApiOperation({ summary: 'Poner precio de venta { priceCents }' })
  setPrice(@Req() r: AuthRequest, @Param('id') id: string, @Param('productId') pid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.setPrice(repo, pid, Number(b.priceCents), admin));
  }

  @Get('products/:productId/cost-history')
  @ApiOperation({ summary: 'Historial del costo del producto' })
  costHistory(@Req() r: AuthRequest, @Param('id') id: string, @Param('productId') pid: string) {
    return this.cloud.read(r.user.id, id, (repo) => c.costHistory(repo, pid));
  }

  @Get('products/:productId/unbundle')
  @ApiOperation({ summary: 'Desagregación de la caja (o null)' })
  unbundleInfo(@Req() r: AuthRequest, @Param('id') id: string, @Param('productId') pid: string) {
    return this.cloud.read(r.user.id, id, (repo) => c.unbundleInfo(repo, pid));
  }

  @Put('products/:productId/unbundle')
  @ApiOperation({ summary: 'Se puede desagregar: { unitsMilli } unidades por caja; crea el suelto la primera vez' })
  enableUnbundle(@Req() r: AuthRequest, @Param('id') id: string, @Param('productId') pid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, async (repo, admin) => ({ looseId: await c.enableUnbundle(repo, pid, Number(b.unitsMilli), admin) }));
  }

  @Delete('products/:productId/unbundle')
  @ApiOperation({ summary: 'Deja de desagregarse' })
  disableUnbundle(@Req() r: AuthRequest, @Param('id') id: string, @Param('productId') pid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.disableUnbundle(repo, pid, admin));
  }

  @Get('cuban-market')
  @ApiOperation({ summary: 'Catálogo del mercado cubano y si ya se cargó' })
  market(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => c.marketCatalog(repo));
  }

  @Post('cuban-market')
  @ApiOperation({ summary: 'Cargar los productos elegidos { names } (una sola vez por negocio)' })
  loadMarket(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, async (repo, admin) => ({ created: await c.loadMarket(repo, b.names ?? [], admin) }));
  }

  @Get('units')
  @ApiOperation({ summary: 'Unidades de medida' })
  units(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, async (repo) => ({ units: await c.listUnits(repo), suggestions: c.UNIT_DEFS }));
  }

  @Post('units')
  @ApiOperation({ summary: 'Añadir unidad { name, abbreviation, decimals }' })
  addUnit(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.addUnit(repo, b.name ?? '', b.abbreviation ?? '', !!b.decimals, admin));
  }

  @Put('units/:unitId')
  updateUnit(@Req() r: AuthRequest, @Param('id') id: string, @Param('unitId') uid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.updateUnit(repo, uid, b.name ?? '', b.abbreviation ?? '', !!b.decimals, admin));
  }

  @Delete('units/:unitId')
  removeUnit(@Req() r: AuthRequest, @Param('id') id: string, @Param('unitId') uid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.deleteUnit(repo, uid, admin));
  }

  @Get('categories')
  @ApiOperation({ summary: 'Categorías' })
  categories(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => c.listCategories(repo));
  }

  @Post('categories')
  addCategory(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.addCategory(repo, b.name ?? '', admin));
  }

  @Put('categories/:categoryId')
  renameCategory(@Req() r: AuthRequest, @Param('id') id: string, @Param('categoryId') cid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.renameCategory(repo, cid, b.name ?? '', admin));
  }

  @Delete('categories/:categoryId')
  removeCategory(@Req() r: AuthRequest, @Param('id') id: string, @Param('categoryId') cid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.deleteCategory(repo, cid, admin));
  }

  @Get('reasons')
  @ApiOperation({ summary: 'Motivos de ajuste y merma' })
  reasons(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => c.listReasons(repo));
  }

  @Post('reasons')
  @ApiOperation({ summary: 'Añadir motivo { name, direction: IN|OUT|BOTH }' })
  addReason(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.addReason(repo, b.name ?? '', b.direction ?? 'BOTH', admin));
  }

  @Put('reasons/:reasonId')
  updateReason(@Req() r: AuthRequest, @Param('id') id: string, @Param('reasonId') rid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.updateReason(repo, rid, b.name ?? '', b.direction ?? 'BOTH', admin));
  }

  @Patch('reasons/:reasonId/active')
  reasonActive(@Req() r: AuthRequest, @Param('id') id: string, @Param('reasonId') rid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.setReasonActive(repo, rid, !!b.active, admin));
  }

  @Get('settings')
  @ApiOperation({ summary: 'Ajustes del almacén y del negocio' })
  settings(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => c.settings(repo));
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Cambiar ajustes (existencias negativas, mínimo, confirmar transferencias, costo, márgenes, recargo, prefijos)' })
  updateSettings(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => c.updateSettings(repo, b, admin));
  }
}
