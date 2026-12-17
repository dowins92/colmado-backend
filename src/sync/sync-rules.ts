import { canonical } from './sync-json';

/** Cómo se mezcla cada tabla (las mismas reglas que SyncEngine en las apps). */
export enum Kind {
  /** Datos maestros: gana el updated_at más reciente; en empate, el texto canónico mayor. */
  LWW = 'LWW',
  /** Movimientos, líneas, pagos, auditoría…: solo se añaden, nunca cambian. */
  IMMUTABLE = 'IMMUTABLE',
  /** Documentos: el estado solo avanza (borrador → confirmado → anulado); a igual estado, LWW. */
  DOCUMENT = 'DOCUMENT',
}

export interface TableSpec {
  name: string;
  key: string;
  kind: Kind;
}

/** Tablas sincronizadas, en orden de dependencias (los padres antes que los hijos). Base de datos v15. */
export const SPECS: TableSpec[] = [
  { name: 'device', key: 'code', kind: Kind.LWW },
  { name: 'setting', key: 'key', kind: Kind.LWW },
  { name: 'currency', key: 'code', kind: Kind.LWW },
  { name: 'location', key: 'id', kind: Kind.LWW },
  { name: 'category', key: 'id', kind: Kind.LWW },
  { name: 'unit', key: 'id', kind: Kind.LWW },
  { name: 'adjustment_reason', key: 'id', kind: Kind.LWW },
  { name: 'app_user', key: 'id', kind: Kind.LWW },
  { name: 'party', key: 'id', kind: Kind.LWW },
  { name: 'product', key: 'id', kind: Kind.LWW },
  { name: 'recipe', key: 'id', kind: Kind.LWW },
  { name: 'recipe_line', key: 'id', kind: Kind.LWW },
  { name: 'purchase_order', key: 'id', kind: Kind.LWW },
  { name: 'purchase_order_line', key: 'id', kind: Kind.LWW },
  { name: 'exchange_rate', key: 'id', kind: Kind.IMMUTABLE },
  { name: 'cash_session', key: 'id', kind: Kind.LWW },
  { name: 'document', key: 'id', kind: Kind.DOCUMENT },
  { name: 'document_line', key: 'id', kind: Kind.IMMUTABLE },
  { name: 'supply_request', key: 'id', kind: Kind.LWW },
  { name: 'supply_request_line', key: 'id', kind: Kind.LWW },
  { name: 'payment', key: 'id', kind: Kind.IMMUTABLE },
  { name: 'cost_change', key: 'id', kind: Kind.IMMUTABLE },
  { name: 'inventory_movement', key: 'id', kind: Kind.IMMUTABLE },
  { name: 'currency_purchase', key: 'id', kind: Kind.LWW },
  { name: 'customer_payment', key: 'id', kind: Kind.LWW },
  { name: 'stock_count', key: 'id', kind: Kind.LWW },
  { name: 'stock_count_line', key: 'id', kind: Kind.LWW },
  { name: 'staff_profile', key: 'id', kind: Kind.LWW },
  { name: 'staff_attendance', key: 'id', kind: Kind.LWW },
  { name: 'staff_charge', key: 'id', kind: Kind.LWW },
  { name: 'staff_advance', key: 'id', kind: Kind.LWW },
  { name: 'payroll', key: 'id', kind: Kind.LWW },
  { name: 'payroll_line', key: 'id', kind: Kind.LWW },
  { name: 'audit_log', key: 'id', kind: Kind.IMMUTABLE },
];

const BY_NAME = new Map(SPECS.map((s) => [s.name, s]));

/**
 * La regla de una tabla. Una tabla que la nube aún no conoce (de una versión más nueva de la app)
 * se guarda igual, con LWW por su id, para no perder nada.
 */
export function specOf(table: string): TableSpec {
  return BY_NAME.get(table) ?? { name: table, key: 'id', kind: Kind.LWW };
}

/** Orden de las tablas al aplicar o exportar: las conocidas en su orden; las demás, al final. */
export function tableOrder(tables: Iterable<string>): string[] {
  const known = SPECS.map((s) => s.name);
  const all = [...new Set(tables)];
  return [...known.filter((t) => all.includes(t)), ...all.filter((t) => !BY_NAME.has(t)).sort()];
}

function rank(row: Record<string, unknown>): number {
  switch (row['status']) {
    case 'DRAFT':
      return 0;
    case 'CONFIRMED':
      return 1;
    case 'CANCELLED':
      return 2;
    default:
      return -1;
  }
}

function num(v: unknown): number {
  return typeof v === 'number' ? v : 0;
}

/** ¿Hay que guardar la fila recibida en lugar de la que ya hay? (applyRow en SyncEngine) */
export function shouldWrite(spec: TableSpec, local: Record<string, unknown> | null, remote: Record<string, unknown>): boolean {
  if (local === null) return true;
  if (spec.kind === Kind.IMMUTABLE) return false;
  const l = canonical(local);
  const r = canonical(remote);
  if (l === r) return false;
  if (spec.kind === Kind.DOCUMENT && rank(remote) !== rank(local)) return rank(remote) > rank(local);
  const ru = num(remote['updated_at']);
  const lu = num(local['updated_at']);
  return ru !== lu ? ru > lu : r > l;
}

/** Orden de las filas de una tabla en un paquete (rowOrder en SyncEngine): los padres primero. */
export function sortRows(table: string, rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const key = (r: Record<string, unknown>): [number, number | string] => {
    switch (table) {
      case 'category':
        return [r['parent_id'] != null ? 1 : 0, num(r['created_at'])];
      case 'device':
        return [0, num(r['number'])];
      case 'product':
        // Los productos sueltos antes que las cajas que se desagregan en ellos (la caja apunta al suelto)
        return [r['unbundle_into_id'] != null ? 1 : 0, num(r['created_at'])];
      case 'setting':
        return [0, String(r['key'] ?? '')];
      case 'currency':
        return [0, String(r['code'] ?? '')];
      case 'audit_log':
        return [0, num(r['at'])];
      default:
        return [0, num(r['created_at'])];
    }
  };
  return [...rows].sort((a, b) => {
    const [a1, a2] = key(a);
    const [b1, b2] = key(b);
    if (a1 !== b1) return a1 - b1;
    if (a2 < b2) return -1;
    if (a2 > b2) return 1;
    return 0;
  });
}

/** Momento de la fila para ordenar e indexar (updated_at, o created_at / at si no lo tiene). */
export function rowTime(row: Record<string, unknown>): number | null {
  const t = row['updated_at'] ?? row['created_at'] ?? row['at'];
  return typeof t === 'number' ? t : null;
}
