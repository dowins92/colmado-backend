import { Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { gunzipSync, gzipSync } from 'zlib';
import { Db } from '../data/db';
import { PrismaService } from '../prisma/prisma.service';
import { CloudHub, changesetFromJson, changesetToJson } from '../sync/cloud-hub';
import { RepoSyncStore } from '../sync/repo-sync-store';

/** Días que se guardan las copias diarias. */
const KEEP_DAYS = Number(process.env.BACKUP_KEEP_DAYS ?? 30);
/** Copias manuales que se guardan por negocio. */
const KEEP_MANUAL = 10;

/**
 * Servicio de salva: una copia completa de cada negocio al día (y las que pida el dueño), en el mismo
 * formato que viaja entre equipos. Con ella un equipo nuevo o reiniciado recupera el negocio tal como
 * estaba ese día, aunque después se hayan borrado o estropeado datos.
 */
@Injectable()
export class BackupsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(BackupsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly db: Db,
  ) {}

  onModuleInit() {
    // En Vercel no hay procesos permanentes: las copias diarias las lanza Vercel Cron (/cron/backups)
    if (process.env.BACKUP_SCHEDULER === 'off' || process.env.VERCEL) return;
    // Cada hora se revisa qué negocios necesitan su copia del día
    this.timer = setInterval(() => void this.dailyRun(), 60 * 60 * 1000);
    setTimeout(() => void this.dailyRun(), 30_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Hace la copia diaria de los negocios que no tienen una de las últimas 20 horas. */
  async dailyRun(): Promise<number> {
    let made = 0;
    const since = new Date(Date.now() - 20 * 3600 * 1000);
    const businesses = await this.prisma.business.findMany({ where: { isActive: true }, select: { id: true } });
    for (const b of businesses) {
      try {
        const recent = await this.prisma.backup.findFirst({ where: { businessId: b.id, kind: 'daily', createdAt: { gte: since } } });
        if (!recent && (await this.snapshot(b.id, 'daily'))) made++;
      } catch (e) {
        this.log.error(`Copia diaria de ${b.id}: ${e instanceof Error ? e.message : e}`);
      }
    }
    await this.prune();
    return made;
  }

  /** Copia completa del negocio ahora. No repite la copia diaria si no hubo cambios desde la anterior. */
  async snapshot(businessId: string, kind: 'daily' | 'manual') {
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business) throw new NotFoundException('Ese negocio no está enlazado con la nube');
    const full = await this.db.tx(businessId, async (repo) => new CloudHub(businessId, business.hubCode, new RepoSyncStore(repo)).exportAll());
    if (full.toSeq === 0) return null; // aún no hay datos
    if (kind === 'daily') {
      const last = await this.prisma.backup.findFirst({ where: { businessId }, orderBy: { createdAt: 'desc' } });
      if (last && Number(last.seq) === full.toSeq) return null;
    }
    const json = changesetToJson(full);
    const data = gzipSync(Buffer.from(json, 'utf8'));
    const rows = Object.values(full.tables).reduce((t, r) => t + r.length, 0);
    return this.prisma.backup.create({ data: { businessId, seq: BigInt(full.toSeq), rows, bytes: data.length, data, kind } });
  }

  async list(businessId: string) {
    return this.prisma.backup.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true, rows: true, bytes: true, kind: true, seq: true },
    });
  }

  /** La copia comprimida (para descargarla). */
  async file(businessId: string, id: string): Promise<{ name: string; data: Buffer }> {
    const b = await this.prisma.backup.findFirst({ where: { id, businessId } });
    if (!b) throw new NotFoundException('Esa copia no existe');
    const day = b.createdAt.toISOString().slice(0, 16).replace(/[:T]/g, '-');
    return { name: `colmado-${businessId.slice(0, 8)}-${day}.json.gz`, data: Buffer.from(b.data) };
  }

  /** La copia completa (Changeset JSON), para restaurar un equipo. */
  async changesetJson(businessId: string, id: string): Promise<string> {
    const { data } = await this.file(businessId, id);
    return gunzipSync(data).toString('utf8');
  }

  /**
   * Una página de la copia: las filas [offset, offset + limit) en el orden de la copia (los padres antes que
   * los hijos). La primera página es «completa» (el equipo empieza de cero) y solo la última lleva el cursor.
   */
  async page(businessId: string, id: string, offset: number, limit: number): Promise<{ changes: string; total: number; next: number | null }> {
    const cs = changesetFromJson(await this.changesetJson(businessId, id));
    const size = Math.min(Math.max(Math.trunc(limit) || 3000, 100), 20_000);
    const start = Math.max(Math.trunc(offset) || 0, 0);
    const flat: [string, Record<string, unknown>][] = [];
    for (const [table, rows] of Object.entries(cs.tables)) for (const row of rows) flat.push([table, row]);
    const slice = flat.slice(start, start + size);
    const tables: Record<string, Record<string, unknown>[]> = {};
    for (const [table, row] of slice) (tables[table] ??= []).push(row);
    const last = start + size >= flat.length;
    return { changes: changesetToJson({ ...cs, full: start === 0, toSeq: last ? cs.toSeq : 0, tables }), total: flat.length, next: last ? null : start + size };
  }

  /** Quita las copias diarias más viejas que KEEP_DAYS y deja las últimas manuales. */
  async prune(): Promise<void> {
    await this.prisma.backup.deleteMany({ where: { kind: 'daily', createdAt: { lt: new Date(Date.now() - KEEP_DAYS * 24 * 3600 * 1000) } } });
    const manual = await this.prisma.backup.groupBy({ by: ['businessId'], where: { kind: 'manual' }, _count: true });
    for (const m of manual.filter((x) => x._count > KEEP_MANUAL)) {
      const old = await this.prisma.backup.findMany({ where: { businessId: m.businessId, kind: 'manual' }, orderBy: { createdAt: 'desc' }, skip: KEEP_MANUAL, select: { id: true } });
      await this.prisma.backup.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    }
  }
}
