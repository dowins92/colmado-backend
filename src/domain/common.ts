import { DomainError, Repo, Row, nowMillis } from '../data/db';

/** Cantidades en milésimas de la unidad (como en las apps). */
export const QTY_ONE = 1000;

export type Direction = 'IN' | 'OUT' | 'MOVE' | 'SIGNED';

/** Tipos de documento de Colmado: hacia dónde mueven las existencias y su nombre (DocumentType). */
export const DOC_TYPES: Record<string, { direction: Direction; label: string; prefix: string }> = {
  SALE: { direction: 'OUT', label: 'Venta', prefix: 'VEN' },
  SALE_RETURN: { direction: 'IN', label: 'Devolución de venta', prefix: 'DEV' },
  PURCHASE: { direction: 'IN', label: 'Compra a proveedor', prefix: 'COM' },
  RECEIPT: { direction: 'IN', label: 'Recepción de mercancía', prefix: 'ENT' },
  ISSUE: { direction: 'MOVE', label: 'Salida a venta o elaboración', prefix: 'SAL' },
  INTERNAL_USE: { direction: 'OUT', label: 'Consumo interno', prefix: 'CON' },
  SHRINKAGE: { direction: 'OUT', label: 'Merma / dañado', prefix: 'MER' },
  SUPPLIER_RETURN: { direction: 'OUT', label: 'Devolución a proveedor', prefix: 'DPR' },
  TRANSFER: { direction: 'MOVE', label: 'Transferencia', prefix: 'TRA' },
  ADJUSTMENT: { direction: 'SIGNED', label: 'Ajuste', prefix: 'AJU' },
  PHYSICAL_COUNT: { direction: 'SIGNED', label: 'Conteo físico', prefix: 'CFI' },
  PRODUCTION: { direction: 'SIGNED', label: 'Producción', prefix: 'PRO' },
  UNBUNDLE: { direction: 'SIGNED', label: 'Desagregación', prefix: 'DES' },
};

export const ENTRY_TYPES = ['PURCHASE', 'RECEIPT'];
export const EXIT_TYPES = ['ISSUE', 'INTERNAL_USE', 'SHRINKAGE', 'SUPPLIER_RETURN'];

export function docType(type: string) {
  const t = DOC_TYPES[type];
  if (!t) throw new DomainError(`Tipo de documento no válido: ${type}`);
  return t;
}

/** Claves de los ajustes del negocio (las mismas que usan las apps). */
export const SETTINGS = {
  businessId: 'business_id',
  negativeStock: 'allow_negative_stock',
  minStock: 'default_min_stock_milli',
  transferConfirm: 'transfer_requires_confirmation',
  costing: 'costing_method',
  minMargin: 'min_margin_bp',
  targetMargin: 'target_margin_bp',
  prefix: 'doc_prefix_',
  surcharge: 'transfer_surcharge_bp',
  cubanMarket: 'cuban_market_loaded',
} as const;

export async function prefixOf(repo: Repo, type: string): Promise<string> {
  return (await repo.setting(SETTINGS.prefix + type)) ?? docType(type).prefix;
}

/** Número corto de un equipo del negocio (1, 2…), o null si no figura. */
export async function deviceNumber(repo: Repo, code: string): Promise<number | null> {
  const d = await repo.one('device', code);
  return d ? Number(d['number']) : null;
}

/** «ENT-02-0001»: prefijo, número del equipo que lo hizo y número del documento (como en las apps). */
export async function documentNumber(repo: Repo, doc: Row): Promise<string> {
  const device = await deviceNumber(repo, String(doc['origin_device']));
  return formatNumber(await prefixOf(repo, String(doc['type'])), Number(doc['number']), device);
}

export function formatNumber(prefix: string, number: number, device: number | null): string {
  return prefix + (device != null ? '-' + String(device).padStart(2, '0') : '') + '-' + String(number).padStart(4, '0');
}

/**
 * Siguiente número de un tipo de documento para la nube: cada equipo numera lo suyo (por eso el
 * número del equipo va en el texto, p. ej. ENT-01-0003).
 */
export async function nextNumber(repo: Repo, table: string, where: string, params: unknown[]): Promise<number> {
  const r = await repo.sql<{ m: number | null }>(
    `SELECT MAX(number) AS m FROM "${table}" WHERE business_id = $1 AND origin_device = $2${where ? ' AND ' + where : ''}`,
    [repo.businessId, repo.device, ...params],
  );
  return Number(r[0]?.m ?? 0) + 1;
}

export async function setting(repo: Repo, key: string): Promise<string | null> {
  return repo.setting(key);
}

/** Cambia un ajuste del negocio y lo deja en la auditoría. */
export async function putSetting(repo: Repo, key: string, value: string, userId: string): Promise<void> {
  await repo.putSetting(key, value);
  await repo.audit(userId, 'SETTING_CHANGED', 'setting', key, value);
}

export async function allowNegativeStock(repo: Repo): Promise<boolean> {
  return (await repo.setting(SETTINGS.negativeStock)) === '1';
}

/** «1234.50» para los textos de auditoría (como money() en las apps). */
export function moneyText(cents: number): string {
  return `${Math.trunc(cents / 100)}.${String(Math.abs(cents % 100)).padStart(2, '0')}`;
}

export function trimOrNull(s: string | null | undefined): string | null {
  const t = (s ?? '').trim();
  return t ? t : null;
}

export { nowMillis };
