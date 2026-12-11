import { Body as B, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthRequest } from '../auth/jwt.strategy';
import * as a from '../domain/admin';
import { auditLog } from '../domain/reports';
import { CloudService } from './cloud.service';
import type { Body } from './cloud.service';

@ApiTags('Administración')
@ApiBearerAuth()
@Controller('businesses/:id')
export class AdminController {
  constructor(private readonly cloud: CloudService) {}

  @Get('locations')
  @ApiOperation({ summary: 'Almacén central, almacenes, áreas de venta y de elaboración' })
  locations(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => a.listLocations(repo));
  }

  @Post('locations')
  @ApiOperation({ summary: 'Añadir ubicación { name, kind: SALES_AREA|WAREHOUSE|PRODUCTION }' })
  addLocation(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.addLocation(repo, b.name ?? '', b.kind ?? '', admin));
  }

  @Put('locations/:locationId')
  renameLocation(@Req() r: AuthRequest, @Param('id') id: string, @Param('locationId') lid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.renameLocation(repo, lid, b.name ?? '', admin));
  }

  @Delete('locations/:locationId')
  @ApiOperation({ summary: 'Eliminar ubicación vacía y sin nada pendiente' })
  removeLocation(@Req() r: AuthRequest, @Param('id') id: string, @Param('locationId') lid: string) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.removeLocation(repo, lid, admin));
  }

  @Get('currencies')
  @ApiOperation({ summary: 'Monedas con su tasa vigente' })
  currencies(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, (repo) => a.listCurrencies(repo));
  }

  @Post('currencies')
  @ApiOperation({ summary: 'Añadir moneda { code, name, symbol }' })
  addCurrency(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.addCurrency(repo, b.code ?? '', b.name ?? '', b.symbol ?? '', admin));
  }

  @Put('currencies/:code')
  updateCurrency(@Req() r: AuthRequest, @Param('id') id: string, @Param('code') code: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.updateCurrency(repo, code, b.name ?? '', b.symbol ?? '', admin));
  }

  @Patch('currencies/:code/active')
  currencyActive(@Req() r: AuthRequest, @Param('id') id: string, @Param('code') code: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.setCurrencyActive(repo, code, !!b.active, admin));
  }

  @Get('currencies/:code/rates')
  @ApiOperation({ summary: 'Historial de tasas' })
  rates(@Req() r: AuthRequest, @Param('id') id: string, @Param('code') code: string) {
    return this.cloud.read(r.user.id, id, (repo) => a.rateHistory(repo, code));
  }

  @Post('currencies/:code/rates')
  @ApiOperation({ summary: 'Nueva tasa { rateMicro } (moneda base por 1 unidad, en millonésimas)' })
  setRate(@Req() r: AuthRequest, @Param('id') id: string, @Param('code') code: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.setRate(repo, code, Number(b.rateMicro), admin));
  }

  @Get('users')
  @ApiOperation({ summary: 'Usuarios con permisos, áreas y último acceso' })
  users(@Req() r: AuthRequest, @Param('id') id: string) {
    return this.cloud.read(r.user.id, id, async (repo) => ({ users: await a.listUsers(repo), permissions: a.SELLER_PERMISSIONS }));
  }

  @Post('users')
  @ApiOperation({ summary: 'Crear vendedor o elaborador { name, pin, role: SELLER|PRODUCER, permissions, locationIds }' })
  createUser(@Req() r: AuthRequest, @Param('id') id: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.createUser(repo, { name: b.name, pin: String(b.pin ?? ''), role: b.role, permissions: b.permissions, locationIds: b.locationIds }, admin));
  }

  @Put('users/:userId/name')
  renameUser(@Req() r: AuthRequest, @Param('id') id: string, @Param('userId') uid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.renameUser(repo, uid, b.name ?? '', admin));
  }

  @Put('users/:userId/permissions')
  setPermissions(@Req() r: AuthRequest, @Param('id') id: string, @Param('userId') uid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.setPermissions(repo, uid, b.permissions ?? [], admin));
  }

  @Put('users/:userId/locations')
  setLocations(@Req() r: AuthRequest, @Param('id') id: string, @Param('userId') uid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.setUserLocations(repo, uid, b.locationIds ?? [], admin));
  }

  @Put('users/:userId/pin')
  @ApiOperation({ summary: 'Poner PIN nuevo { pin }' })
  resetPin(@Req() r: AuthRequest, @Param('id') id: string, @Param('userId') uid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.resetPin(repo, uid, String(b.pin ?? ''), admin));
  }

  @Patch('users/:userId/active')
  userActive(@Req() r: AuthRequest, @Param('id') id: string, @Param('userId') uid: string, @B() b: Body) {
    return this.cloud.run(r.user.id, id, (repo, admin) => a.setUserActive(repo, uid, !!b.active, admin));
  }

  @Get('audit')
  @ApiOperation({ summary: 'Auditoría (filtros: from, to, userId, action, limit)' })
  audit(@Req() r: AuthRequest, @Param('id') id: string, @Query() q: Body) {
    return this.cloud.read(r.user.id, id, (repo) => auditLog(repo, {
      from: q.from ? Number(q.from) : undefined, to: q.to ? Number(q.to) : undefined, userId: q.userId, action: q.action, limit: q.limit ? Number(q.limit) : undefined,
    }));
  }
}
