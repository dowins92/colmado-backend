import { Repo, Row } from '../data/db';
import { SYNCED, TABLE } from '../data/tables';
import { DeviceInfo, StoredRow, SyncStore } from './sync-store';

/**
 * Las filas del negocio para el hub de sincronización, en las tablas de Colmado. Además de guardar
 * cada fila, hace lo mismo que SyncEngine en las apps: los permisos y áreas viajan con el usuario y
 * cada movimiento nuevo actualiza las existencias.
 */
export class RepoSyncStore implements SyncStore {
  constructor(private readonly repo: Repo) {}

  async getRow(table: string, key: string): Promise<Record<string, unknown> | null> {
    if (!TABLE[table]?.synced) return null;
    const row = await this.repo.one(table, key);
    return row && table === 'app_user' ? { ...row, ...(await this.repo.userChildren(key)) } : row;
  }

  async putRow(table: string, key: string, data: Record<string, unknown>): Promise<number> {
    // Una tabla que la nube no conoce (app más nueva) no se guarda, como en las apps
    if (!TABLE[table]?.synced) return this.maxSeq();
    const isNewMovement = table === 'inventory_movement' && !(await this.repo.one(table, key));
    const seq = await this.repo.write(table, data as Row);
    if (table === 'app_user') {
      await this.repo.setUserChildren(key, (data['_permissions'] as string[] | undefined) ?? [], (data['_locations'] as string[] | undefined) ?? []);
    }
    if (isNewMovement) await this.repo.addStock(String(data['product_id']), String(data['location_id']), Number(data['qty_delta_milli']));
    return seq;
  }

  async rowsSince(seq: number, limit?: number): Promise<StoredRow[]> {
    const out: StoredRow[] = [];
    for (const t of SYNCED) {
      const rows = await this.repo.sql(`SELECT * FROM "${t.name}" WHERE business_id = $1 AND sync_seq > $2 ORDER BY sync_seq${limit ? ` LIMIT ${Math.trunc(limit)}` : ''}`, [this.repo.businessId, seq]);
      for (const r of rows) {
        const { business_id: _b, sync_seq, ...data } = r;
        const key = String(data[t.key!]);
        out.push({ table: t.name, key, data: t.name === 'app_user' ? { ...data, ...(await this.repo.userChildren(key)) } : data, seq: Number(sync_seq) });
      }
    }
    out.sort((a, b) => a.seq - b.seq);
    return limit ? out.slice(0, limit) : out;
  }

  allRows(): Promise<StoredRow[]> {
    return this.rowsSince(-1);
  }

  maxSeq(): Promise<number> {
    return this.repo.maxSeq();
  }

  async rowsOf(table: string): Promise<Record<string, unknown>[]> {
    return this.repo.list(table);
  }

  async device(code: string): Promise<DeviceInfo | null> {
    const r = await this.repo.sql<{ code: string; receivedSeq: number }>(
      `SELECT code, "receivedSeq" FROM "Device" WHERE "businessId" = $1 AND code = $2`, [this.repo.businessId, code]);
    return r[0] ? { code: r[0].code, receivedSeq: Number(r[0].receivedSeq) } : null;
  }

  async setReceived(code: string, seq: number): Promise<void> {
    await this.repo.sql(`UPDATE "Device" SET "receivedSeq" = $3 WHERE "businessId" = $1 AND code = $2`, [this.repo.businessId, code, seq]);
  }
}
