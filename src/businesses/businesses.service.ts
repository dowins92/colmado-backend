import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { checkLicense, todayIso } from '../sync/license';
import { LinkBusinessDto } from './dto/link-business.dto';

import { HUB_CODE } from '../data/db';
export { HUB_CODE };

@Injectable()
export class BusinessesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Enlaza un negocio con la cuenta (desde la app de la dueña, con la licencia de ese equipo). */
  async link(accountId: string, dto: LinkBusinessDto) {
    const check = checkLicense(dto.license, dto.deviceCode, todayIso());
    if (check.status !== 'valid') {
      throw new BadRequestException(
        check.status === 'expired' ? `La licencia venció el ${check.license.expiresOn}` :
        check.status === 'wrong-device' ? 'La licencia no es de ese equipo' : 'La licencia no es válida',
      );
    }
    const existing = await this.prisma.business.findUnique({ where: { id: dto.businessId } });
    if (existing && existing.ownerId && existing.ownerId !== accountId) throw new ConflictException('Ese negocio ya está enlazado con otra cuenta');
    const l = check.license;
    const business = existing
      ? await this.prisma.business.update({ where: { id: dto.businessId }, data: { name: dto.name.trim(), syncSecret: dto.syncSecret, ownerId: accountId, isActive: true } })
      : await this.prisma.business.create({ data: { id: dto.businessId, name: dto.name.trim(), syncSecret: dto.syncSecret, ownerId: accountId, hubCode: HUB_CODE } });
    await this.prisma.device.upsert({
      where: { businessId_code: { businessId: business.id, code: dto.deviceCode } },
      create: { businessId: business.id, code: dto.deviceCode, licenseSerial: l.serial, licenseExpires: l.expiresOn, modules: l.modules },
      update: { licenseSerial: l.serial, licenseExpires: l.expiresOn, modules: l.modules },
    });
    return this.detail(accountId, business.id);
  }

  async list(accountId: string) {
    const list = await this.prisma.business.findMany({
      where: { ownerId: accountId },
      include: { devices: true, _count: { select: { backups: true } } },
      orderBy: { name: 'asc' },
    });
    return list.map((b) => ({
      id: b.id,
      name: b.name,
      isActive: b.isActive,
      devices: b.devices.length,
      lastContact: b.devices.map((d) => d.lastContact).filter((d): d is Date => !!d).sort((x, y) => y.getTime() - x.getTime())[0] ?? null,
      synced: b.devices.some((d) => !!d.lastContact),
      backups: b._count.backups,
    }));
  }

  async detail(accountId: string, businessId: string) {
    const b = await this.owned(accountId, businessId);
    const devices = await this.prisma.device.findMany({ where: { businessId }, orderBy: { createdAt: 'asc' } });
    return {
      id: b.id,
      name: b.name,
      isActive: b.isActive,
      linkedAt: b.createdAt,
      devices: devices.map((d) => ({
        code: d.code, name: d.name, licenseExpires: d.licenseExpires, modules: d.modules, lastContact: d.lastContact,
      })),
    };
  }

  /** El negocio, si es de esta cuenta. */
  async owned(accountId: string, businessId: string) {
    const b = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!b) throw new NotFoundException('Ese negocio no está enlazado con la nube');
    if (b.ownerId !== accountId) throw new ForbiddenException('Ese negocio no es de esta cuenta');
    return b;
  }
}
