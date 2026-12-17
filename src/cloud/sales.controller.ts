import { Body as B, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../auth/jwt.strategy';
import * as s from '../domain/sales';
import { CloudService, period } from './cloud.service';
import type { Body } from './cloud.service';

@ApiTags('Ventas y caja')
@ApiBearerAuth()
@Controller('businesses/:id')
export class SalesController {
  constructor(private readonly cloud: CloudService) {}

  @Get('sales')
  @ApiOperation({ summary: 'Ventas del período (from, to en ms; locationId) con su resumen' })
  sales(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    const [f, t] = period(q.from, q.to);
    return this.cloud.read(r.user.id, id, async (repo) => {
      const list = await s.listSales(repo, f, t, q.locationId);
      return { summary: s.salesSummary(list), sales: list };
    });
  }

  @Post('sales')
  @ApiOperation({
    summary: 'Vender (con la caja del área abierta)',
    description: '{ locationId, lines: [{ productId, qtyMilli }], discountCents?, method: CASH|TRANSFER|CARD|CREDIT|MIXED, cashCents?, transferCode?, payerPhone?, customerId?, currencyCode? }',
  })
  sell(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.sell(repo, b as s.SaleInput, admin));
  }

  @Post('sales/:saleId/cancel')
  @ApiOperation({ summary: 'Anular venta { reason }' })
  cancel(@Req() r: AuthRequest, @Param('id') id: string, @Param('saleId') sid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.cancelSale(repo, sid, admin, b.reason ?? ''));
  }

  @Get('sales/:saleId/returnable')
  @ApiOperation({ summary: 'Lo que aún se puede devolver de la venta' })
  returnable(@Req() r: AuthRequest, @Param('id') id: string, @Param('saleId') sid: string) {
    return this.cloud.read(r.user.id, id, async (repo) => ({ lines: await s.returnable(repo, sid), reasons: s.RETURN_REASONS }));
  }

  @Post('sales/:saleId/returns')
  @ApiOperation({ summary: 'Registrar devolución { items: [{ productId, qtyMilli, damaged }], reason, notes }' })
  registerReturn(@Req() r: AuthRequest, @Param('id') id: string, @Param('saleId') sid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.registerReturn(repo, sid, b.items ?? [], b.reason ?? '', b.notes ?? null, admin));
  }

  @Get('returns')
  returns(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    const [f, t] = period(q.from, q.to);
    return this.cloud.read(r.user.id, id, (repo) => s.listReturns(repo, f, t, q.locationId));
  }

  @Get('cash-sessions')
  @ApiOperation({ summary: 'Cajas (turnos), abiertas y cerradas' })
  sessions(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => s.listCashSessions(repo));
  }

  @Get('cash-sessions/:sessionId/sales')
  @ApiOperation({ summary: 'Ventas de un turno de caja, con su resumen y sus devoluciones' })
  shiftSales(@Req() r: AuthRequest, @Param('id') id: string, @Param('sessionId') sid: string) {
    return this.cloud.read(r.user.id, id, (repo) => s.salesOfShift(repo, sid));
  }

  @Get('cash-sessions/:sessionId')
  @ApiOperation({ summary: 'Arqueo del turno' })
  summary(@Req() r: AuthRequest, @Param('id') id: string, @Param('sessionId') sid: string) {
    return this.cloud.read(r.user.id, id, (repo) => s.cashSummary(repo, sid));
  }

  @Post('cash-sessions')
  @ApiOperation({ summary: 'Abrir caja { locationId, openingCents }' })
  open(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.openCash(repo, b.locationId, Number(b.openingCents ?? 0), admin));
  }

  @Post('cash-sessions/:sessionId/close')
  @ApiOperation({ summary: 'Cerrar caja { countedCents, notes }' })
  close(@Req() r: AuthRequest, @Param('id') id: string, @Param('sessionId') sid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.closeCash(repo, sid, Number(b.countedCents), b.notes ?? null, admin));
  }

  @Get('customers')
  @ApiOperation({ summary: 'Clientes con lo que deben' })
  customers(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => s.listCustomers(repo));
  }

  @Post('customers')
  addCustomer(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.addCustomer(repo, b.name ?? '', b.phone ?? null, b.notes ?? null, admin));
  }

  @Put('customers/:customerId')
  updateCustomer(@Req() r: AuthRequest, @Param('id') id: string, @Param('customerId') cid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.updateCustomer(repo, cid, b.name ?? '', b.phone ?? null, b.notes ?? null, admin));
  }

  @Delete('customers/:customerId')
  removeCustomer(@Req() r: AuthRequest, @Param('id') id: string, @Param('customerId') cid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.removeCustomer(repo, cid, admin));
  }

  @Get('customers/:customerId')
  @ApiOperation({ summary: 'Cuenta del cliente: saldo y movimientos' })
  customer(@Req() r: AuthRequest, @Param('id') id: string, @Param('customerId') cid: string) {
    return this.cloud.read(r.user.id, id, async (repo) => ({ ...(await s.balance(repo, cid)), history: await s.customerHistory(repo, cid) }));
  }

  @Post('customers/:customerId/payments')
  @ApiOperation({ summary: 'Abono { amountCents, method: CASH|TRANSFER|CARD, locationId, notes, transferCode, payerPhone }' })
  pay(@Req() r: AuthRequest, @Param('id') id: string, @Param('customerId') cid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.payDebt(repo, cid, { amountCents: Number(b.amountCents), method: b.method, locationId: b.locationId, notes: b.notes, transferCode: b.transferCode, payerPhone: b.payerPhone }, admin));
  }

  @Post('customer-payments/:paymentId/cancel')
  cancelPayment(@Req() r: AuthRequest, @Param('id') id: string, @Param('paymentId') pid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.cancelDebtPayment(repo, pid, admin));
  }

  @Get('currency-purchases')
  purchases(@Req() r: AuthRequest, @Param('id') id: string, @Query('locationId') locationId?: string) {
    return this.cloud.read(r.user.id, id, (repo) => s.listCurrencyPurchases(repo, locationId ?? null));
  }

  @Post('currency-purchases')
  @ApiOperation({ summary: 'Comprar divisas { code, amountCents, rateMicro (la que vio), locationId }' })
  buy(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => s.buyCurrency(repo, b.code, Number(b.amountCents), Number(b.rateMicro), b.locationId, admin));
  }
}
