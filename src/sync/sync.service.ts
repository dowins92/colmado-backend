import { Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { Db, Repo } from '../data/db';
import { PrismaService } from '../prisma/prisma.service';
import { BackupsService } from '../backups/backups.service';
import { CloudHub, SyncError, changesetFromJson, changesetToJson } from './cloud-hub';
import { checkLicense, todayIso } from './license';
import { RepoSyncStore } from './repo-sync-store';
import { keyFor, openWithInfo, seal } from './sync-crypto';

/** Tamaño de página que pide el equipo (las apps nuevas); sin él, todo de una vez como antes. */
function pageSize(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.max(Math.trunc(n), 100), 20_000) : undefined;
}

const OPS = new Set(['hello', 'join', 'sync', 'wait', 'seed', 'backups', 'restore']);

/**
 * Atiende a los equipos de un negocio con el protocolo de sincronización de las apps (SyncProtocol):
 * - hello: estado del negocio y cursores (y registra el equipo).
 * - join: registra el equipo y le entrega la copia completa.
 * - sync: aplica sus cambios y le devuelve los de la nube, en un solo viaje.
 * - wait: espera a que haya cambios nuevos (para que lleguen al momento).
 * Y para el servicio de salva:
 * - seed: el equipo sube la copia completa del negocio (al enlazarlo con la nube).
 * - backups: copias guardadas del negocio.
 * - restore: la copia completa de una copia guardada (o la de ahora), para restaurar un equipo.
 * Los mensajes van cifrados con la clave del negocio; además cada equipo presenta su licencia.
 */
@Injectable()
export class SyncService {
  private readonly log = new Logger(SyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly db: Db,
    private readonly backups: BackupsService,
  ) {}

  async handle(businessId: string, op: string, body: Buffer): Promise<Buffer> {
    if (!OPS.has(op)) throw new NotFoundException(`Operación desconocida: ${op}`);
    const business = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!business || !business.isActive) throw new NotFoundException('Ese negocio no está enlazado con la nube');
    const key = keyFor(business.syncSecret);
    let request: Record<string, unknown>;
    let compressed = false;
    try {
      ({ message: request, compressed } = openWithInfo(key, body));
    } catch {
      // Sin la clave del negocio no se puede leer ni escribir nada
      throw new UnauthorizedException('Mensaje no autorizado');
    }
    let response: Record<string, unknown>;
    try {
      response = await this.answer(business.id, business.hubCode, op, request);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Error en la nube';
      if (!(e instanceof SyncError)) this.log.error(`${op} de ${String(request['device'])}: ${message}`, e instanceof Error ? e.stack : undefined);
      response = { error: e instanceof SyncError ? message : 'Error en la nube; inténtalo de nuevo' };
    }
    return seal(key, response, compressed);
  }

  private async answer(businessId: string, hubCode: string, op: string, request: Record<string, unknown>): Promise<Record<string, unknown>> {
    const device = typeof request['device'] === 'string' ? request['device'] : null;
    if (!device) throw new SyncError('Falta el dispositivo');
    const name = typeof request['name'] === 'string' ? request['name'] : undefined;
    await this.checkDevice(businessId, device, request['license'], name);

    switch (op) {
      case 'wait':
        return this.waitForChanges(businessId, Number(request['since'] ?? 0), Number(request['timeoutMs'] ?? 25_000));
      case 'backups':
        return { backups: (await this.backups.list(businessId)).map((b) => ({ id: b.id, at: b.createdAt.getTime(), rows: b.rows, kind: b.kind })) };
      case 'restore': {
        const id = typeof request['backup'] === 'string' ? request['backup'] : null;
        const full = id ? await this.backups.changesetJson(businessId, id) : await this.db.tx(businessId, async (repo) => {
          const hub = new CloudHub(businessId, hubCode, new RepoSyncStore(repo));
          await hub.registerDevice(device, name ?? 'Equipo');
          return changesetToJson(await hub.exportAll());
        });
        return { full };
      }
    }

    return this.db.tx(businessId, async (repo) => {
      const hub = new CloudHub(businessId, hubCode, new RepoSyncStore(repo));
      switch (op) {
        case 'hello':
          return hub.hello(device, name);
        case 'join':
          return hub.join(device, name ?? 'Móvil');
        case 'seed': {
          const json = request['changes'];
          if (typeof json !== 'string') throw new SyncError('Falta la copia del negocio');
          // Primero la copia: así los equipos conservan los números que ya tenían en el negocio
          const r = await hub.apply(changesetFromJson(json));
          await hub.registerDevice(hubCode, 'Nube');
          await hub.registerDevice(device, name ?? 'Móvil principal');
          return { applied: r.applied, skipped: r.skipped, conflicts: r.conflicts, seq: await repo.maxSeq() };
        }
        default:
          return hub.sync(device, typeof request['changes'] === 'string' ? request['changes'] : undefined, Number(request['since'] ?? 0), pageSize(request['maxRows']));
      }
    });
  }

  /**
   * Solo sincronizan los equipos con licencia válida. La licencia viaja en hello y join (y puede ir en
   * cualquier mensaje); la nube recuerda hasta cuándo vale para los mensajes siguientes.
   */
  private async checkDevice(businessId: string, code: string, licenseText: unknown, name?: string): Promise<void> {
    const today = todayIso();
    if (typeof licenseText === 'string' && licenseText.trim()) {
      const check = checkLicense(licenseText, code, today);
      switch (check.status) {
        case 'bad-signature':
        case 'invalid':
          throw new SyncError('La licencia de este equipo no es válida');
        case 'wrong-device':
          throw new SyncError('La licencia no es de este equipo');
        case 'expired':
          throw new SyncError(`La licencia de este equipo venció el ${check.license.expiresOn}`);
      }
      const l = check.license;
      await this.prisma.device.upsert({
        where: { businessId_code: { businessId, code } },
        create: { businessId, code, name, licenseSerial: l.serial, licenseExpires: l.expiresOn, modules: l.modules, lastContact: new Date() },
        update: { ...(name ? { name } : {}), licenseSerial: l.serial, licenseExpires: l.expiresOn, modules: l.modules, lastContact: new Date() },
      });
      return;
    }
    const known = await this.prisma.device.findUnique({ where: { businessId_code: { businessId, code } } });
    if (!known || !known.licenseExpires) throw new SyncError('Este equipo debe presentar su licencia para usar la nube');
    if (today > known.licenseExpires) throw new SyncError(`La licencia de este equipo venció el ${known.licenseExpires}`);
    await this.prisma.device.update({ where: { id: known.id }, data: { lastContact: new Date() } });
  }

  /** «wait»: espera (como mucho [timeoutMs], hasta 60 s) a que la nube tenga cambios después de [since]. */
  private async waitForChanges(businessId: string, since: number, timeoutMs: number): Promise<Record<string, unknown>> {
    const timeout = Math.min(Math.max(timeoutMs, 0), 60_000);
    const start = Date.now();
    for (;;) {
      const client = await this.db.pool.connect();
      let seq = 0;
      try {
        seq = await new Repo(client, businessId).maxSeq();
      } finally {
        client.release();
      }
      if (seq > since || Date.now() - start >= timeout) return { seq };
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }
}
