import { decode, encode } from './sync-json';
import { shouldWrite, sortRows, specOf, tableOrder } from './sync-rules';
import { StoredRow, SyncStore } from './sync-store';

export const CHANGESET_FORMAT = 1;

export interface Changeset {
  business: string;
  from: string;
  toSeq: number;
  full: boolean;
  tables: Record<string, Record<string, unknown>[]>;
}

export interface ApplyResult {
  applied: number;
  skipped: number;
  conflicts: number;
}

export class SyncError extends Error {}

export function changesetToJson(cs: Changeset): string {
  return encode({ v: CHANGESET_FORMAT, business: cs.business, from: cs.from, toSeq: cs.toSeq, full: cs.full, tables: cs.tables });
}

export function changesetFromJson(json: string): Changeset {
  const m = decode(json) as Record<string, unknown> | null;
  if (!m || typeof m !== 'object') throw new SyncError('Paquete no válido');
  if (m['v'] !== CHANGESET_FORMAT) throw new SyncError(`Versión de paquete no admitida: ${String(m['v'])}`);
  return {
    business: String(m['business']),
    from: String(m['from']),
    toSeq: Number(m['toSeq']),
    full: m['full'] === true,
    tables: (m['tables'] ?? {}) as Record<string, Record<string, unknown>[]>,
  };
}

/**
 * La nube como «móvil principal» del negocio: aplica los cambios de cada equipo con las mismas
 * reglas que SyncEngine y le devuelve los que le faltan. Trabaja sobre un [SyncStore] dentro de la
 * transacción del negocio.
 */
export class CloudHub {
  constructor(
    private readonly businessId: string,
    private readonly hubCode: string,
    private readonly store: SyncStore,
    private readonly clock: () => number = Date.now,
  ) {}

  /** «hello»: estado del negocio y cursores; registra el equipo si aún no figura. */
  async hello(device: string, name?: string): Promise<Record<string, unknown>> {
    if (name && name.trim()) await this.registerDevice(device, name.trim().slice(0, 40));
    const known = (await this.store.getRow('device', device)) !== null;
    return {
      business: this.businessId,
      host: await this.hubNumber(),
      registered: known,
      received: (await this.store.device(device))?.receivedSeq ?? 0,
      seq: await this.store.maxSeq(),
    };
  }

  /** «join»: registra el equipo y le entrega la copia completa del negocio. */
  async join(device: string, name: string): Promise<Record<string, unknown>> {
    const number = await this.registerDevice(device, name.trim().slice(0, 40) || 'Móvil');
    return { number, full: changesetToJson(await this.exportAll()) };
  }

  /** «sync»: aplica lo que manda el equipo y le devuelve lo de la nube desde su cursor. */
  /** [maxRows]: como mucho estas filas en la respuesta; si quedan más, «more» y el equipo vuelve a pedir. */
  async sync(device: string, changesJson: string | undefined, since: number, maxRows?: number): Promise<Record<string, unknown>> {
    if ((await this.store.getRow('device', device)) === null) throw new SyncError('Este móvil no está unido al negocio');
    const applied = changesJson ? await this.apply(changesetFromJson(changesJson)) : { applied: 0, skipped: 0, conflicts: 0 };
    const page = await this.exportChanges(since, maxRows);
    return {
      changes: changesetToJson(page.changeset),
      applied: applied.applied,
      conflicts: applied.conflicts,
      more: page.more,
    };
  }

  async apply(cs: Changeset): Promise<ApplyResult> {
    if (cs.business !== this.businessId) throw new SyncError('Los datos son de otro negocio: no se pueden mezclar');
    let applied = 0;
    let skipped = 0;
    for (const table of tableOrder(Object.keys(cs.tables))) {
      const spec = specOf(table);
      for (const row of cs.tables[table] ?? []) {
        const key = row[spec.key];
        if (typeof key !== 'string') {
          skipped++;
          continue;
        }
        const local = await this.store.getRow(table, key);
        if (shouldWrite(spec, local, row)) {
          await this.store.putRow(table, key, row);
          applied++;
        } else {
          skipped++;
        }
      }
    }
    await this.store.setReceived(cs.from, cs.toSeq);
    return { applied, skipped, conflicts: 0 };
  }

  /** Cambios guardados en la nube después de [since] (el cursor que guarda el equipo). */
  async exportChanges(since: number, maxRows?: number): Promise<{ changeset: Changeset; more: boolean }> {
    const to = await this.store.maxSeq();
    // Si el equipo va «por delante» (la nube se restauró), se le manda todo: aplicar dos veces no cambia nada
    const from = since > to ? -1 : since;
    // Una fila de más dice si quedan más después de esta página
    const rows = await this.store.rowsSince(from, maxRows ? maxRows + 1 : undefined);
    const more = maxRows !== undefined && rows.length > maxRows;
    const page = more ? rows.slice(0, maxRows) : rows;
    // Con páginas, el cursor del equipo avanza hasta la última fila enviada
    const toSeq = more ? page[page.length - 1].seq : to;
    return { changeset: { business: this.businessId, from: this.hubCode, toSeq, full: false, tables: group(page) }, more };
  }

  async exportAll(): Promise<Changeset> {
    const to = await this.store.maxSeq();
    return { business: this.businessId, from: this.hubCode, toSeq: to, full: true, tables: group(await this.store.allRows()) };
  }

  /** Registra un equipo en la tabla device del negocio (si no está) y devuelve su número corto. */
  async registerDevice(code: string, name: string): Promise<number> {
    const existing = await this.store.getRow('device', code);
    if (existing) return Number(existing['number']);
    if (code !== this.hubCode) await this.registerDevice(this.hubCode, 'Nube');
    const numbers = (await this.store.rowsOf('device')).map((d) => Number(d['number']) || 0);
    const number = (numbers.length ? Math.max(...numbers) : 0) + 1;
    const now = this.clock();
    await this.store.putRow('device', code, { code, number, name, created_at: now, updated_at: now, origin_device: this.hubCode });
    return number;
  }

  private async hubNumber(): Promise<number | null> {
    const row = await this.store.getRow('device', this.hubCode);
    return row ? Number(row['number']) : null;
  }
}

function group(rows: StoredRow[]): Record<string, Record<string, unknown>[]> {
  const byTable = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    if (!byTable.has(r.table)) byTable.set(r.table, []);
    byTable.get(r.table)!.push(r.data);
  }
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const t of tableOrder(byTable.keys())) out[t] = sortRows(t, byTable.get(t)!);
  return out;
}
