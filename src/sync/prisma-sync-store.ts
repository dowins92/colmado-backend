import { Prisma } from '@prisma/client';
import { DeviceInfo, StoredRow, SyncStore } from './sync-store';

type Tx = Prisma.TransactionClient;

/** Las filas del negocio en PostgreSQL (tabla SyncRow, con el número de cambio de la secuencia sync_seq). */
export class PrismaSyncStore implements SyncStore {
  constructor(
    private readonly tx: Tx,
    private readonly businessId: string,
  ) {}

  /** Bloquea el negocio hasta el final de la transacción: un equipo sincroniza detrás de otro. */
  static async lock(tx: Tx, businessId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${businessId}))`;
  }

  async getRow(table: string, key: string): Promise<Record<string, unknown> | null> {
    const row = await this.tx.syncRow.findUnique({
      where: { businessId_tbl_key: { businessId: this.businessId, tbl: table, key } },
      select: { data: true },
    });
    return (row?.data as Record<string, unknown> | undefined) ?? null;
  }

  async putRow(table: string, key: string, data: Record<string, unknown>): Promise<number> {
    const time = data['updated_at'] ?? data['created_at'] ?? data['at'];
    const updatedAt = typeof time === 'number' ? BigInt(Math.trunc(time)) : null;
    const rows = await this.tx.$queryRaw<{ seq: bigint }[]>`
      INSERT INTO "SyncRow" ("businessId", "tbl", "key", "data", "seq", "updatedAt")
      VALUES (${this.businessId}, ${table}, ${key}, ${JSON.stringify(data)}::jsonb, nextval('sync_seq'), ${updatedAt})
      ON CONFLICT ("businessId", "tbl", "key")
      DO UPDATE SET "data" = EXCLUDED."data", "seq" = EXCLUDED."seq", "updatedAt" = EXCLUDED."updatedAt"
      RETURNING "seq"`;
    return Number(rows[0].seq);
  }

  async rowsSince(seq: number): Promise<StoredRow[]> {
    const rows = await this.tx.syncRow.findMany({
      where: { businessId: this.businessId, seq: { gt: BigInt(seq) } },
      orderBy: { seq: 'asc' },
    });
    return rows.map((r) => ({ table: r.tbl, key: r.key, data: r.data as Record<string, unknown>, seq: Number(r.seq) }));
  }

  async allRows(): Promise<StoredRow[]> {
    return this.rowsSince(-1);
  }

  async maxSeq(): Promise<number> {
    const r = await this.tx.syncRow.aggregate({ where: { businessId: this.businessId }, _max: { seq: true } });
    return Number(r._max.seq ?? 0);
  }

  async rowsOf(table: string): Promise<Record<string, unknown>[]> {
    const rows = await this.tx.syncRow.findMany({ where: { businessId: this.businessId, tbl: table }, select: { data: true } });
    return rows.map((r) => r.data as Record<string, unknown>);
  }

  async device(code: string): Promise<DeviceInfo | null> {
    const d = await this.tx.device.findUnique({ where: { businessId_code: { businessId: this.businessId, code } } });
    return d ? { code: d.code, receivedSeq: Number(d.receivedSeq) } : null;
  }

  async setReceived(code: string, seq: number): Promise<void> {
    await this.tx.device.updateMany({ where: { businessId: this.businessId, code }, data: { receivedSeq: BigInt(seq) } });
  }
}
