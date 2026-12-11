import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Pool, PoolClient, types } from 'pg';
import { TABLE, TableMeta } from './tables';

// Los BIGINT de PostgreSQL llegan como número (importes, cantidades y fechas de Colmado caben de sobra)
types.setTypeParser(20, (v) => Number(v));

/** Código con el que la nube figura como un equipo más de cada negocio (numera sus documentos). */
export const HUB_CODE = 'CLM-NUBE';

export type Row = Record<string, any>;

/** Error de negocio que se explica al usuario (400). */
export class DomainError extends Error {}

/** Existencia insuficiente al mover mercancía. */
export class StockShortage extends DomainError {
  constructor(
    readonly productId: string,
    readonly locationId: string,
    readonly availableMilli: number,
    readonly requestedMilli: number,
  ) {
    super('No hay existencia suficiente');
  }
}

let lastNow = 0;

/** Reloj de la nube: nunca repite ni retrocede (como SyncClock en las apps). */
export function nowMillis(): number {
  lastNow = Math.max(Date.now(), lastNow + 1);
  return lastNow;
}

export function newId(): string {
  return randomUUID();
}

function q(name: string): string {
  return `"${name.replace(/"/g, '')}"`;
}

/**
 * Las filas de UN negocio dentro de una transacción. Toda lectura y escritura filtra por el negocio:
 * así una sola base sirve a todos sin mezclar datos.
 */
export class Repo {
  constructor(
    readonly client: PoolClient,
    readonly businessId: string,
    readonly device: string = HUB_CODE,
  ) {}

  async sql<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
    const r = await this.client.query(text, params as any[]);
    return r.rows as T[];
  }

  private meta(table: string): TableMeta {
    const t = TABLE[table];
    if (!t) throw new Error(`Tabla desconocida: ${table}`);
    return t;
  }

  /** Una columna que no existe es un error de programación: mejor fallar que perder el dato. */
  private checkColumns(t: TableMeta, row: Row) {
    for (const k of Object.keys(row)) if (!t.columns.some((c) => c.name === k)) throw new Error(`La tabla ${t.name} no tiene la columna ${k}`);
  }

  /** Quita las columnas internas de la nube (negocio y número de cambio). */
  private clean(row: Row): Row {
    const { business_id: _b, sync_seq: _s, ...rest } = row;
    return rest;
  }

  async one(table: string, key: string): Promise<Row | null> {
    const t = this.meta(table);
    const rows = await this.sql(`SELECT * FROM ${q(table)} WHERE business_id = $1 AND ${q(t.key!)} = $2`, [this.businessId, key]);
    return rows[0] ? this.clean(rows[0]) : null;
  }

  /** Filas con los valores dados (null = IS NULL), en el orden indicado. */
  async list(table: string, where: Row = {}, orderBy?: string): Promise<Row[]> {
    this.meta(table);
    const params: unknown[] = [this.businessId];
    const conds = ['business_id = $1'];
    for (const [k, v] of Object.entries(where)) {
      if (v === null) conds.push(`${q(k)} IS NULL`);
      else {
        params.push(v);
        conds.push(`${q(k)} = $${params.length}`);
      }
    }
    const rows = await this.sql(`SELECT * FROM ${q(table)} WHERE ${conds.join(' AND ')}${orderBy ? ` ORDER BY ${orderBy}` : ''}`, params);
    return rows.map((r) => this.clean(r));
  }

  /** Último número de cambio del negocio (0 si no hay). */
  async maxSeq(): Promise<number> {
    const parts = Object.values(TABLE).filter((t) => t.synced).map((t) => `SELECT MAX(sync_seq) AS s FROM ${q(t.name)} WHERE business_id = $1`);
    const r = await this.sql<{ m: number | null }>(`SELECT MAX(s) AS m FROM (${parts.join(' UNION ALL ')}) x`, [this.businessId]);
    return Number(r[0]?.m ?? 0);
  }

  /**
   * Guarda la fila tal cual (insertar o reemplazar) con un número de cambio nuevo: así les llega a los
   * equipos en su próxima sincronización. Devuelve ese número.
   */
  async write(table: string, row: Row): Promise<number> {
    const t = this.meta(table);
    const cols = t.columns.filter((c) => c.name in row);
    const names = ['business_id', ...cols.map((c) => c.name)];
    const values: unknown[] = [this.businessId, ...cols.map((c) => row[c.name] ?? null)];
    const pk = t.key ? [t.key] : table === 'stock' ? ['product_id', 'location_id'] : table === 'user_permission' ? ['user_id', 'permission'] : ['user_id', 'location_id'];
    const placeholders = values.map((_, i) => `$${i + 1}`);
    if (t.synced) {
      names.push('sync_seq');
      placeholders.push(`nextval('sync_seq')`);
    }
    const updates = names.filter((n) => n !== 'business_id' && !pk.includes(n)).map((n) => `${q(n)} = EXCLUDED.${q(n)}`);
    const r = await this.sql<{ sync_seq?: number }>(
      `INSERT INTO ${q(table)} (${names.map(q).join(', ')}) VALUES (${placeholders.join(', ')})
       ON CONFLICT (business_id, ${pk.map(q).join(', ')}) ${updates.length ? `DO UPDATE SET ${updates.join(', ')}` : 'DO NOTHING'}
       ${t.synced ? 'RETURNING sync_seq' : ''}`,
      values,
    );
    return Number(r[0]?.sync_seq ?? 0);
  }

  /** Fila nueva completa: los valores por defecto del esquema, más el equipo de origen y las fechas. */
  async insert(table: string, row: Row): Promise<Row> {
    const t = this.meta(table);
    this.checkColumns(t, row);
    const now = nowMillis();
    const full: Row = {};
    for (const c of t.columns) {
      if (c.name in row) full[c.name] = row[c.name];
      else if (c.default !== undefined) full[c.name] = c.default;
      else if (c.name === 'created_at' || c.name === 'updated_at') full[c.name] = now;
      else if (c.name === 'origin_device') full[c.name] = this.device;
      else if (c.name === 'id' && t.key === 'id') full[c.name] = newId();
      else full[c.name] = null;
    }
    await this.write(table, full);
    return full;
  }

  /** Cambia columnas de una fila (y su updated_at, si tiene): el cambio viaja a los equipos. */
  async update(table: string, key: string, patch: Row): Promise<Row> {
    const t = this.meta(table);
    this.checkColumns(t, patch);
    const current = await this.one(table, key);
    if (!current) throw new DomainError('El registro no existe');
    const next: Row = { ...current, ...patch };
    if (t.columns.some((c) => c.name === 'updated_at') && !('updated_at' in patch)) next['updated_at'] = nowMillis();
    await this.write(table, next);
    return next;
  }

  async audit(userId: string | null, action: string, entity: string | null, entityId: string | null, details: string | null): Promise<void> {
    await this.insert('audit_log', { id: newId(), at: nowMillis(), user_id: userId, action, entity, entity_id: entityId, details, origin_device: this.device });
  }

  // ------------------------------------------------------------ Ajustes

  async setting(key: string): Promise<string | null> {
    return (await this.one('setting', key))?.['value'] ?? null;
  }

  async putSetting(key: string, value: string): Promise<void> {
    await this.write('setting', { key, value, updated_at: nowMillis() });
  }

  // ------------------------------------------------------------ Existencias (no viajan: salen de los movimientos)

  async stockOf(productId: string, locationId: string): Promise<number> {
    const r = await this.sql<{ qty_milli: number }>(
      `SELECT qty_milli FROM "stock" WHERE business_id = $1 AND product_id = $2 AND location_id = $3`,
      [this.businessId, productId, locationId],
    );
    return Number(r[0]?.qty_milli ?? 0);
  }

  async addStock(productId: string, locationId: string, delta: number): Promise<void> {
    await this.sql(
      `INSERT INTO "stock" (business_id, product_id, location_id, qty_milli, updated_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (business_id, product_id, location_id) DO UPDATE SET qty_milli = "stock".qty_milli + EXCLUDED.qty_milli, updated_at = EXCLUDED.updated_at`,
      [this.businessId, productId, locationId, delta, nowMillis()],
    );
  }

  /** Existencia total de un producto en todas las ubicaciones. */
  async totalStock(productId: string): Promise<number> {
    const r = await this.sql<{ t: number | null }>(`SELECT SUM(qty_milli) AS t FROM "stock" WHERE business_id = $1 AND product_id = $2`, [this.businessId, productId]);
    return Number(r[0]?.t ?? 0);
  }

  // ------------------------------------------------------------ Usuarios: permisos y áreas viajan con el usuario

  async userChildren(userId: string): Promise<{ _permissions: string[]; _locations: string[] }> {
    const perms = await this.sql<{ permission: string }>(`SELECT permission FROM "user_permission" WHERE business_id = $1 AND user_id = $2`, [this.businessId, userId]);
    const locs = await this.sql<{ location_id: string }>(`SELECT location_id FROM "user_location" WHERE business_id = $1 AND user_id = $2`, [this.businessId, userId]);
    return { _permissions: perms.map((p) => p.permission).sort(), _locations: locs.map((l) => l.location_id).sort() };
  }

  async setUserChildren(userId: string, permissions: string[] | undefined, locations: string[] | undefined): Promise<void> {
    if (permissions) {
      await this.sql(`DELETE FROM "user_permission" WHERE business_id = $1 AND user_id = $2`, [this.businessId, userId]);
      for (const p of new Set(permissions)) await this.write('user_permission', { user_id: userId, permission: p });
    }
    if (locations) {
      await this.sql(`DELETE FROM "user_location" WHERE business_id = $1 AND user_id = $2`, [this.businessId, userId]);
      for (const l of new Set(locations)) await this.write('user_location', { user_id: userId, location_id: l });
    }
  }
}

/** Conexión a la base única y transacciones por negocio. */
@Injectable()
export class Db implements OnModuleDestroy {
  readonly pool = new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DB_POOL ?? 10) });

  /**
   * Ejecuta [fn] en una transacción del negocio, con su cerrojo: lo que hace un equipo o la web en un
   * negocio se aplica de uno en uno (otros negocios no esperan).
   */
  async tx<T>(businessId: string, fn: (repo: Repo) => Promise<T>, device = HUB_CODE): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [businessId]);
      const result = await fn(new Repo(client, businessId, device));
      await client.query('COMMIT');
      return result;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
