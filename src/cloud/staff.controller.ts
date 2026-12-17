import { Body as B, Controller, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../auth/jwt.strategy';
import { DomainError } from '../data/db';
import * as st from '../domain/staff';
import { CloudService } from './cloud.service';
import type { Body } from './cloud.service';

/** Personal y nómina (módulo de pago «Personal»): fichas, asistencia, faltantes, anticipos y nóminas. */
@ApiTags('Personal y nómina')
@ApiBearerAuth()
@Controller('businesses/:id')
export class StaffController {
  constructor(private readonly cloud: CloudService) {}

  private async guard(r: AuthRequest, id: string) {
    await this.cloud.read(r.user.id, id, async () => null);
    await this.cloud.requireModule(id, 'Personal', 'Personal y nómina');
  }

  @Get('staff')
  @ApiOperation({ summary: 'Personal: cada usuario con su ficha, su forma de pago y lo pendiente' })
  async members(@Req() r: AuthRequest, @Param('id') id: string) {
    await this.guard(r, id);
    return this.cloud.read(r.user.id, id, (repo) => st.members(repo));
  }

  @Put('staff/:userId')
  @ApiOperation({ summary: 'Guardar la ficha { fullName, idCard, phone, jobTitle, hiredOn, leftOn, payAccount, monthlyCents, perShiftCents, perHourCents, commissionBp, commissionBase, active, notes }' })
  async save(@Req() r: AuthRequest, @Param('id') id: string, @Param('userId') uid: string, @B() b: Body) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, (repo, admin) => st.saveProfile(repo, uid, b as st.StaffInput, admin));
  }

  @Post('staff/:userId/attendance')
  @ApiOperation({ summary: 'Marcar entrada o salida { locationId }' })
  async attendance(@Req() r: AuthRequest, @Param('id') id: string, @Param('userId') uid: string, @B() b: Body) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, async (repo) => ({ message: await st.toggleAttendance(repo, uid, b.locationId ?? null) }));
  }

  @Get('staff/:userId/attendance')
  async attendanceOf(@Req() r: AuthRequest, @Param('id') id: string, @Param('userId') uid: string, @Query() q: Body) {
    await this.guard(r, id);
    return this.cloud.read(r.user.id, id, (repo) => st.attendance(repo, uid, Number(q.from ?? 0), Number(q.to ?? Date.now() + 1)));
  }

  @Get('staff-charges')
  @ApiOperation({ summary: 'Faltantes (responsabilidad material): onlyPending, userId, sessionId' })
  async charges(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    await this.guard(r, id);
    return this.cloud.read(r.user.id, id, (repo) => st.charges(repo, { userId: q.userId, sessionId: q.sessionId, onlyPending: q.onlyPending === 'true' }));
  }

  @Post('staff-charges')
  @ApiOperation({ summary: 'Cargar un faltante { userId, kind: STOCK_SHORTAGE|CASH_SHORTAGE|OTHER, amountCents, description }' })
  async addCharge(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, (repo, admin) => st.addCharge(repo, b.userId, b.kind, Number(b.amountCents), b.description ?? null, admin));
  }

  @Post('staff-charges/:chargeId/forgive')
  async forgive(@Req() r: AuthRequest, @Param('id') id: string, @Param('chargeId') cid: string) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, (repo, admin) => st.forgiveCharge(repo, cid, admin));
  }

  @Get('cash-sessions/:sessionId/workers')
  @ApiOperation({ summary: 'Quiénes trabajaron en el turno (para la responsabilidad material)' })
  async workers(@Req() r: AuthRequest, @Param('id') id: string, @Param('sessionId') sid: string) {
    await this.guard(r, id);
    return this.cloud.read(r.user.id, id, (repo) => st.sessionWorkers(repo, sid));
  }

  @Post('cash-sessions/:sessionId/close-with-responsibility')
  @ApiOperation({ summary: 'Aplicar responsabilidad material y cerrar { countedCents, notes, split: { userId: céntimos } } (sin split, a partes iguales)' })
  async closeWithResponsibility(@Req() r: AuthRequest, @Param('id') id: string, @Param('sessionId') sid: string, @B() b: Body) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, (repo, admin) => st.closeWithResponsibility(repo, sid, Number(b.countedCents), b.notes ?? null, b.split ?? null, admin));
  }

  @Get('staff-advances')
  async advances(@Req() r: AuthRequest, @Param('id') id: string, @Query('userId') userId?: string) {
    await this.guard(r, id);
    return this.cloud.read(r.user.id, id, (repo) => st.advances(repo, { userId }));
  }

  @Post('staff-advances')
  @ApiOperation({ summary: 'Dar un anticipo { userId, amountCents, method: CASH|TRANSFER|OTHER, locationId (efectivo de su caja), notes }' })
  async addAdvance(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, (repo, admin) => st.addAdvance(repo, b.userId, Number(b.amountCents), b.method, b.locationId ?? null, b.notes ?? null, admin));
  }

  @Post('staff-advances/:advanceId/cancel')
  async cancelAdvance(@Req() r: AuthRequest, @Param('id') id: string, @Param('advanceId') aid: string) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, (repo, admin) => st.cancelAdvance(repo, aid, admin));
  }

  @Get('payroll-settings')
  async settings(@Req() r: AuthRequest, @Param('id') id: string) {
    await this.guard(r, id);
    return this.cloud.read(r.user.id, id, async (repo) => ({ periodKind: await st.periodKind(repo), deductions: await st.deductions(repo) }));
  }

  @Put('payroll-settings')
  @ApiOperation({ summary: 'Período { periodKind: WEEKLY|BIWEEKLY|MONTHLY } y descuentos legales { deductions: [{ name, bp }] }' })
  async setSettings(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, async (repo, admin) => {
      if (b.periodKind) await st.setPeriodKind(repo, b.periodKind, admin);
      if (Array.isArray(b.deductions)) await st.setDeductions(repo, b.deductions, admin);
      return { periodKind: await st.periodKind(repo), deductions: await st.deductions(repo) };
    });
  }

  @Get('payrolls')
  async payrolls(@Req() r: AuthRequest, @Param('id') id: string) {
    await this.guard(r, id);
    return this.cloud.read(r.user.id, id, (repo) => st.payrolls(repo));
  }

  @Post('payrolls')
  @ApiOperation({ summary: 'Nómina en borrador del período { from, to } (ms) con las personas de ficha activa' })
  async create(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, async (repo, admin) => st.payrollDetail(repo, await st.createDraft(repo, Number(b.from), Number(b.to), admin, b.notes)));
  }

  @Get('payrolls/:payrollId')
  async detail(@Req() r: AuthRequest, @Param('id') id: string, @Param('payrollId') pid: string) {
    await this.guard(r, id);
    return this.cloud.read(r.user.id, id, (repo) => st.payrollDetail(repo, pid));
  }

  @Put('payroll-lines/:lineId/bonus')
  @ApiOperation({ summary: 'Bonificación de una persona en un borrador { bonusCents, notes }' })
  async bonus(@Req() r: AuthRequest, @Param('id') id: string, @Param('lineId') lid: string, @B() b: Body) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, (repo) => st.setBonus(repo, lid, Number(b.bonusCents), b.notes));
  }

  @Post('payrolls/:payrollId/:action')
  @ApiOperation({ summary: 'recalculate | approve | pay | cancel' })
  async action(@Req() r: AuthRequest, @Param('id') id: string, @Param('payrollId') pid: string, @Param('action') action: string) {
    await this.guard(r, id);
    return this.cloud.run(r.user.id, id, async (repo, admin) => {
      if (action === 'recalculate') await st.recalculate(repo, pid);
      else if (action === 'approve') await st.approve(repo, pid, admin);
      else if (action === 'pay') await st.markPaid(repo, pid, admin);
      else if (action === 'cancel') await st.cancelPayroll(repo, pid, admin);
      else throw new DomainError('Acción desconocida');
      return st.payrollDetail(repo, pid);
    });
  }
}
