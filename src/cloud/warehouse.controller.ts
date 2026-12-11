import { Body as B, Controller, Get, Param, Post, Put, Delete, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../auth/jwt.strategy';
import { documentDetail } from '../domain/inventory';
import * as w from '../domain/warehouse';
import { CloudService } from './cloud.service';
import type { Body } from './cloud.service';

@ApiTags('Almacén')
@ApiBearerAuth()
@Controller('businesses/:id')
export class WarehouseController {
  constructor(private readonly cloud: CloudService) {}

  @Get('documents')
  @ApiOperation({ summary: 'Documentos: kind = entries | exits | transfers | all' })
  @ApiQuery({ name: 'kind', required: false })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  documents(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    return this.cloud.read(r.user.id, id, (repo) => w.listDocuments(repo, q.kind ?? 'all', Number(q.limit ?? 100), q.from ? Number(q.from) : undefined, q.to ? Number(q.to) : undefined));
  }

  @Get('documents/:documentId')
  @ApiOperation({ summary: 'Documento con sus líneas y pagos' })
  document(@Req() r: AuthRequest, @Param('id') id: string, @Param('documentId') did: string) {
    return this.cloud.read(r.user.id, id, (repo) => documentDetail(repo, did));
  }

  @Post('operations')
  @ApiOperation({
    summary: 'Entrada, salida, merma, consumo, devolución a proveedor o transferencia',
    description: '{ type: PURCHASE|RECEIPT|ISSUE|INTERNAL_USE|SHRINKAGE|SUPPLIER_RETURN|TRANSFER, lines: [{ productId, qtyMilli, unitCostCents?, expiresOn? }], fromLocationId?, toLocationId?, partyId?, reasonId?, notes?, currencyCode?, rateMicro? }',
  })
  post(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.postOperation(repo, {
      type: b.type, lines: b.lines ?? [], fromLocationId: b.fromLocationId, toLocationId: b.toLocationId, partyId: b.partyId, reasonId: b.reasonId,
      notes: b.notes, currencyCode: b.currencyCode, rateMicro: b.rateMicro,
    }, admin));
  }

  @Post('operations/issue-unbundled')
  @ApiOperation({ summary: 'Salida al área desagregando algunas cajas { fromLocationId, toLocationId, lines, unbundled: [productId] }' })
  issueUnbundled(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.issueUnbundled(repo, b.fromLocationId, b.toLocationId, b.lines ?? [], b.unbundled ?? [], admin, b.notes));
  }

  @Post('operations/unbundle')
  @ApiOperation({ summary: 'Desagregar cajas en una ubicación { locationId, productId, boxesMilli }' })
  unbundle(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.unbundle(repo, b.locationId, b.productId, Number(b.boxesMilli), admin, b.notes));
  }

  @Post('documents/:documentId/cancel')
  @ApiOperation({ summary: 'Anular documento { reason }: movimientos inversos' })
  cancel(@Req() r: AuthRequest, @Param('id') id: string, @Param('documentId') did: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.cancelOperation(repo, did, admin, b.reason ?? ''));
  }

  @Post('documents/:documentId/receive')
  @ApiOperation({ summary: 'Confirmar la recepción de una transferencia pendiente' })
  receive(@Req() r: AuthRequest, @Param('id') id: string, @Param('documentId') did: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.receiveTransfer(repo, did, admin));
  }

  @Get('suppliers')
  suppliers(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => w.listSuppliers(repo));
  }

  @Post('suppliers')
  @ApiOperation({ summary: 'Añadir proveedor { name, phone, notes }' })
  addSupplier(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.addSupplier(repo, b.name ?? '', b.phone ?? null, b.notes ?? null, admin));
  }

  @Put('suppliers/:supplierId')
  updateSupplier(@Req() r: AuthRequest, @Param('id') id: string, @Param('supplierId') sid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.updateSupplier(repo, sid, b.name ?? '', b.phone ?? null, b.notes ?? null, admin));
  }

  @Delete('suppliers/:supplierId')
  removeSupplier(@Req() r: AuthRequest, @Param('id') id: string, @Param('supplierId') sid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.removeSupplier(repo, sid, admin));
  }

  @Get('purchase-orders')
  orders(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => w.listOrders(repo));
  }

  @Get('purchase-orders/:orderId')
  order(@Req() r: AuthRequest, @Param('id') id: string, @Param('orderId') oid: string) {
    return this.cloud.read(r.user.id, id, (repo) => w.orderDetail(repo, oid));
  }

  @Post('purchase-orders')
  @ApiOperation({ summary: 'Orden de compra { supplierId, locationId, expectedOn, notes, lines: [{ productId, qtyMilli, unitCostCents }] }' })
  createOrder(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.createOrder(repo, { supplierId: b.supplierId, locationId: b.locationId, expectedOn: b.expectedOn, notes: b.notes, lines: b.lines ?? [] }, admin));
  }

  @Post('purchase-orders/:orderId/receive')
  @ApiOperation({ summary: 'Recibir mercancía { received: { lineId: qtyMilli } }' })
  receiveOrder(@Req() r: AuthRequest, @Param('id') id: string, @Param('orderId') oid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.receiveOrder(repo, oid, b.received ?? {}, admin));
  }

  @Post('purchase-orders/:orderId/cancel')
  cancelOrder(@Req() r: AuthRequest, @Param('id') id: string, @Param('orderId') oid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.cancelOrder(repo, oid, admin));
  }

  @Get('supply-requests')
  @ApiOperation({ summary: 'Pedidos de materias primas de las áreas de elaboración' })
  requests(@Req() r: AuthRequest, @Param('id') id: string, @Query('locationId') locationId?: string) {
    return this.cloud.read(r.user.id, id, (repo) => w.listRequests(repo, locationId));
  }

  @Post('supply-requests/:requestId/serve')
  @ApiOperation({ summary: 'Atender pedido { fromLocationId, quantities: { lineId: qtyMilli } }' })
  serve(@Req() r: AuthRequest, @Param('id') id: string, @Param('requestId') rid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.serveRequest(repo, rid, b.fromLocationId, b.quantities ?? {}, admin));
  }

  @Post('supply-requests/:requestId/reject')
  reject(@Req() r: AuthRequest, @Param('id') id: string, @Param('requestId') rid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.rejectRequest(repo, rid, b.reason ?? '', admin));
  }

  @Get('counts')
  @ApiOperation({ summary: 'Conteos físicos' })
  counts(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => w.listCounts(repo));
  }

  @Get('counts/:countId')
  count(@Req() r: AuthRequest, @Param('id') id: string, @Param('countId') cid: string) {
    return this.cloud.read(r.user.id, id, (repo) => w.countDetail(repo, cid));
  }

  @Post('counts')
  @ApiOperation({ summary: 'Abrir conteo { locationId, notes }' })
  openCount(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, async (repo, admin) => ({ countId: await w.openCount(repo, b.locationId, b.notes ?? null, admin) }));
  }

  @Put('counts/:countId/lines/:lineId')
  @ApiOperation({ summary: 'Anotar lo contado { countedMilli } (null lo borra)' })
  setCounted(@Req() r: AuthRequest, @Param('id') id: string, @Param('lineId') lid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo) => w.setCounted(repo, lid, b.countedMilli == null ? null : Number(b.countedMilli)));
  }

  @Post('counts/:countId/close')
  @ApiOperation({ summary: 'Cerrar conteo: ajusta a lo contado' })
  closeCount(@Req() r: AuthRequest, @Param('id') id: string, @Param('countId') cid: string) {
    return this.cloud.run(r.user.id, id, async (repo, admin) => ({ adjustment: await w.closeCount(repo, cid, admin) }));
  }

  @Post('counts/:countId/cancel')
  cancelCount(@Req() r: AuthRequest, @Param('id') id: string, @Param('countId') cid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => w.cancelCount(repo, cid, admin));
  }
}
