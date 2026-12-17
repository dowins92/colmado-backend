import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Db, DomainError, Repo } from '../data/db';
import { BusinessesService } from '../businesses/businesses.service';
import { adminOf } from '../domain/admin';
import { CloudHub } from '../sync/cloud-hub';
import { RepoSyncStore } from '../sync/repo-sync-store';

/**
 * Puerta de la web a los datos de un negocio: comprueba que el negocio es de la cuenta, abre su
 * transacción (con el cerrojo del negocio, como la sincronización) y actúa como su administradora.
 * Lo que se hace aquí queda con el equipo «CLM-NUBE» y llega a los móviles en su próxima sincronización.
 */
@Injectable()
export class CloudService {
  constructor(
    private readonly db: Db,
    private readonly businesses: BusinessesService,
    private readonly prisma: PrismaService,
  ) {}

  /** Un módulo de pago (p. ej. «Personal»): lo tiene si la licencia vigente de algún equipo del negocio lo incluye. */
  async requireModule(businessId: string, module: string, label: string): Promise<void> {
    const today = new Date().toISOString().slice(0, 10);
    const devices = await this.prisma.device.findMany({ where: { businessId } });
    if (!devices.some((d) => d.modules.includes(module) && (!d.licenseExpires || d.licenseExpires >= today))) {
      throw new ForbiddenException(`La licencia de este negocio no incluye ${label}`);
    }
  }

  async run<T>(accountId: string, businessId: string, fn: (repo: Repo, adminId: string) => Promise<T>): Promise<T> {
    const business = await this.businesses.owned(accountId, businessId);
    if (!business.isActive) throw new BadRequestException('Este negocio está desactivado en la nube');
    try {
      return await this.db.tx(businessId, async (repo) => {
        const admin = String((await adminOf(repo))['id']);
        // La nube numera sus documentos como un equipo más del negocio (p. ej. VEN-03-0001)
        await new CloudHub(businessId, business.hubCode, new RepoSyncStore(repo)).registerDevice(business.hubCode, 'Nube');
        return fn(repo, admin);
      }, business.hubCode);
    } catch (e) {
      if (e instanceof DomainError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  /** Solo lectura: no necesita que el negocio tenga datos todavía. */
  async read<T>(accountId: string, businessId: string, fn: (repo: Repo) => Promise<T>): Promise<T> {
    const business = await this.businesses.owned(accountId, businessId);
    try {
      return await this.db.tx(businessId, fn, business.hubCode);
    } catch (e) {
      if (e instanceof DomainError) throw new BadRequestException(e.message);
      throw e;
    }
  }
}

/** Período en milisegundos; por defecto, las últimas 24 horas. */
export function period(from?: string, to?: string): [number, number] {
  const t = to !== undefined && to !== '' ? Number(to) : Date.now();
  const f = from !== undefined && from !== '' ? Number(from) : t - 24 * 3600 * 1000;
  if (!Number.isFinite(f) || !Number.isFinite(t) || f >= t) throw new BadRequestException('Período no válido (from y to en milisegundos, from < to)');
  return [f, t];
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function int(v: unknown, name: string): number {
  const n = Number(v);
  if (!Number.isFinite(n) || !Number.isInteger(n)) throw new BadRequestException(`${name} debe ser un número entero`);
  return n;
}

/** Cuerpo libre de una petición (cada regla de Colmado valida lo suyo y explica el error en español). */
export type Body = Record<string, any>;
