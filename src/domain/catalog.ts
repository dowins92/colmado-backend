import { DomainError, Repo, Row, newId, nowMillis } from '../data/db';
import { DOC_TYPES, QTY_ONE, SETTINGS, documentNumber, moneyText, putSetting, trimOrNull } from './common';
import { CUBAN_MARKET, MarketItem } from './cuban-market.data';

/** Unidades de medida conocidas (Nomenclators.units en la app). */
export const UNIT_DEFS = [
  { name: 'Unidad', abbreviation: 'und.', decimals: false }, { name: 'Kilogramo', abbreviation: 'kg', decimals: true },
  { name: 'Libra', abbreviation: 'lb', decimals: true }, { name: 'Litro', abbreviation: 'L', decimals: true },
  { name: 'Paquete', abbreviation: 'paq.', decimals: false }, { name: 'Caja', abbreviation: 'caja', decimals: false },
  { name: 'Gramo', abbreviation: 'g', decimals: true }, { name: 'Onza', abbreviation: 'oz', decimals: true },
  { name: 'Mililitro', abbreviation: 'ml', decimals: true }, { name: 'Galón', abbreviation: 'gal', decimals: true },
  { name: 'Docena', abbreviation: 'doc.', decimals: false }, { name: 'Botella', abbreviation: 'bot.', decimals: false },
  { name: 'Lata', abbreviation: 'lata', decimals: false }, { name: 'Bolsa', abbreviation: 'bolsa', decimals: false },
  { name: 'Pomo', abbreviation: 'pomo', decimals: false }, { name: 'Saco', abbreviation: 'saco', decimals: false },
  { name: 'Metro', abbreviation: 'm', decimals: true }, { name: 'Par', abbreviation: 'par', decimals: false },
];

export interface ProductInput {
  name: string;
  categoryId?: string | null;
  unitId: string;
  barcode?: string | null;
  costCents: number;
  priceCents: number;
  minStockMilli: number;
  favorite?: boolean;
  /** Dibujo: «art:Forma:RRGGBB». */
  art?: string | null;
}

const live = (r: Row) => r['deleted_at'] == null;
const sameName = (a: unknown, b: string) => String(a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

// ---------------------------------------------------------------- Productos

/** Catálogo completo: con categoría, unidad, existencia total y si se desagrega; activos primero. */
export async function listProducts(repo: Repo): Promise<Row[]> {
  return repo.sql(
    `SELECT p.id, p.name, p.category_id, c.name AS category_name, p.unit_id, u.name AS unit_name, u.abbreviation AS unit_abbr,
            u.allows_decimals AS unit_decimals, p.barcode, p.cost_cents, p.price_cents, p.min_stock_milli, p.favorite, p.image_path,
            p.active, p.unbundle_into_id, p.unbundle_qty_milli, p.created_at, p.updated_at,
            COALESCE((SELECT SUM(s.qty_milli) FROM "stock" s WHERE s.business_id = p.business_id AND s.product_id = p.id), 0) AS stock_milli,
            EXISTS (SELECT 1 FROM "stock" s WHERE s.business_id = p.business_id AND s.product_id = p.id) AS has_entered
     FROM "product" p
     LEFT JOIN "unit" u ON u.business_id = p.business_id AND u.id = p.unit_id
     LEFT JOIN "category" c ON c.business_id = p.business_id AND c.id = p.category_id
     WHERE p.business_id = $1 AND p.deleted_at IS NULL
     ORDER BY p.active DESC, lower(p.name)`,
    [repo.businessId],
  );
}

async function validateProduct(repo: Repo, input: ProductInput, excludeId: string | null): Promise<void> {
  if (!input.name || !input.name.trim()) throw new DomainError('El nombre es obligatorio');
  if (input.priceCents < 0 || input.costCents < 0) throw new DomainError('Los importes no pueden ser negativos');
  if (input.minStockMilli < 0) throw new DomainError('El mínimo no puede ser negativo');
  if (!(await repo.one('unit', input.unitId))) throw new DomainError('Elige una unidad de medida válida');
  if (input.categoryId && !(await repo.one('category', input.categoryId))) throw new DomainError('Elige una categoría válida');
  const code = trimOrNull(input.barcode);
  if (code) {
    const other = (await repo.list('product', { barcode: code })).find((p) => live(p));
    if (other && other['id'] !== excludeId) throw new DomainError(`El código ${code} ya lo tiene «${other['name']}»`);
  }
}

export async function createProduct(repo: Repo, input: ProductInput, userId: string): Promise<Row> {
  await validateProduct(repo, input, null);
  const p = await repo.insert('product', {
    id: newId(), name: input.name.trim(), category_id: input.categoryId ?? null, unit_id: input.unitId, barcode: trimOrNull(input.barcode),
    cost_cents: input.costCents, price_cents: input.priceCents, min_stock_milli: input.minStockMilli, max_stock_milli: null,
    favorite: input.favorite ? 1 : 0, image_path: input.art ?? null, active: 1,
  });
  await repo.audit(userId, 'PRODUCT_CREATED', 'product', p['id'], p['name']);
  return p;
}

export async function updateProduct(repo: Repo, id: string, input: ProductInput, userId: string): Promise<Row> {
  await validateProduct(repo, input, id);
  const before = await repo.one('product', id);
  if (!before || !live(before)) throw new DomainError('El producto no existe');
  const p = await repo.update('product', id, {
    name: input.name.trim(), category_id: input.categoryId ?? null, unit_id: input.unitId, barcode: trimOrNull(input.barcode),
    cost_cents: input.costCents, price_cents: input.priceCents, min_stock_milli: input.minStockMilli, favorite: input.favorite ? 1 : 0,
    image_path: input.art ?? before['image_path'],
  });
  const priceChanged = Number(before['price_cents']) !== input.priceCents;
  await repo.audit(userId, priceChanged ? 'PRICE_CHANGED' : 'PRODUCT_UPDATED', 'product', id,
    priceChanged ? `precio ${moneyText(Number(before['price_cents']))} → ${moneyText(input.priceCents)}` : input.name.trim());
  return p;
}

/** Desactivar no borra: el producto deja de venderse pero su historial se conserva. */
export async function setProductActive(repo: Repo, id: string, active: boolean, userId: string): Promise<void> {
  await repo.update('product', id, { active: active ? 1 : 0 });
  await repo.audit(userId, active ? 'PRODUCT_ENABLED' : 'PRODUCT_DISABLED', 'product', id, null);
}

/** Pone un precio de venta (por ejemplo, el sugerido por el margen). */
export async function setPrice(repo: Repo, id: string, priceCents: number, userId: string, action = 'PRICE_CHANGED'): Promise<void> {
  if (priceCents <= 0) throw new DomainError('El precio debe ser mayor que cero');
  const p = await repo.one('product', id);
  if (!p) throw new DomainError('El producto no existe');
  await repo.update('product', id, { price_cents: priceCents });
  await repo.audit(userId, action, 'product', id, `${p['price_cents']} → ${priceCents}`);
}

// ---------------------------------------------------------------- Unidades, categorías y motivos

export async function listUnits(repo: Repo) {
  return (await repo.list('unit', { deleted_at: null }, 'lower(name)'));
}

export async function addUnit(repo: Repo, name: string, abbreviation: string, decimals: boolean, userId: string): Promise<Row> {
  const n = name.trim(); const a = abbreviation.trim();
  if (!n || !a) throw new DomainError('Indica el nombre y la abreviatura');
  if ((await listUnits(repo)).some((u) => sameName(u['name'], n))) throw new DomainError(`La unidad «${n}» ya existe`);
  const u = await repo.insert('unit', { id: newId(), name: n, abbreviation: a, allows_decimals: decimals ? 1 : 0 });
  await repo.audit(userId, 'UNIT_ADDED', 'unit', u['id'], n);
  return u;
}

export async function updateUnit(repo: Repo, id: string, name: string, abbreviation: string, decimals: boolean, userId: string): Promise<void> {
  const n = name.trim(); const a = abbreviation.trim();
  if (!n || !a) throw new DomainError('Indica el nombre y la abreviatura');
  if ((await listUnits(repo)).some((u) => u['id'] !== id && sameName(u['name'], n))) throw new DomainError(`La unidad «${n}» ya existe`);
  await repo.update('unit', id, { name: n, abbreviation: a, allows_decimals: decimals ? 1 : 0 });
  await repo.audit(userId, 'UNIT_UPDATED', 'unit', id, n);
}

export async function deleteUnit(repo: Repo, id: string, userId: string): Promise<void> {
  const used = (await repo.list('product', { unit_id: id })).filter(live).length;
  if (used > 0) throw new DomainError(`No se puede quitar: la usan ${used} productos`);
  if ((await listUnits(repo)).length <= 1) throw new DomainError('Debe quedar al menos una unidad');
  await repo.update('unit', id, { deleted_at: nowMillis() });
  await repo.audit(userId, 'UNIT_REMOVED', 'unit', id, null);
}

export async function listCategories(repo: Repo) {
  return repo.list('category', { deleted_at: null }, 'lower(name)');
}

export async function addCategory(repo: Repo, name: string, userId: string): Promise<Row> {
  const n = name.trim();
  if (!n) throw new DomainError('Indica el nombre de la categoría');
  if ((await listCategories(repo)).some((c) => sameName(c['name'], n))) throw new DomainError(`La categoría «${n}» ya existe`);
  const c = await repo.insert('category', { id: newId(), name: n, parent_id: null });
  await repo.audit(userId, 'CATEGORY_ADDED', 'category', c['id'], n);
  return c;
}

export async function renameCategory(repo: Repo, id: string, name: string, userId: string): Promise<void> {
  const n = name.trim();
  if (!n) throw new DomainError('Indica el nombre de la categoría');
  if ((await listCategories(repo)).some((c) => c['id'] !== id && sameName(c['name'], n))) throw new DomainError(`La categoría «${n}» ya existe`);
  await repo.update('category', id, { name: n });
  await repo.audit(userId, 'CATEGORY_RENAMED', 'category', id, n);
}

export async function deleteCategory(repo: Repo, id: string, userId: string): Promise<void> {
  const used = (await repo.list('product', { category_id: id })).filter(live).length;
  if (used > 0) throw new DomainError(`No se puede quitar: tiene ${used} productos. Cámbialos de categoría primero.`);
  await repo.update('category', id, { deleted_at: nowMillis() });
  await repo.audit(userId, 'CATEGORY_REMOVED', 'category', id, null);
}

export async function listReasons(repo: Repo) {
  return repo.list('adjustment_reason', { deleted_at: null }, 'lower(name)');
}

export async function addReason(repo: Repo, name: string, direction: 'IN' | 'OUT' | 'BOTH', userId: string): Promise<Row> {
  const n = name.trim();
  if (!n) throw new DomainError('Indica el motivo');
  if ((await listReasons(repo)).some((r) => sameName(r['name'], n))) throw new DomainError(`El motivo «${n}» ya existe`);
  const r = await repo.insert('adjustment_reason', { id: newId(), name: n, direction, active: 1 });
  await repo.audit(userId, 'REASON_ADDED', 'adjustment_reason', r['id'], n);
  return r;
}

export async function updateReason(repo: Repo, id: string, name: string, direction: 'IN' | 'OUT' | 'BOTH', userId: string): Promise<void> {
  const n = name.trim();
  if (!n) throw new DomainError('Indica el motivo');
  if ((await listReasons(repo)).some((r) => r['id'] !== id && sameName(r['name'], n))) throw new DomainError(`El motivo «${n}» ya existe`);
  await repo.update('adjustment_reason', id, { name: n, direction });
  await repo.audit(userId, 'REASON_UPDATED', 'adjustment_reason', id, n);
}

/** Los motivos no se borran (los usan documentos antiguos): se desactivan. */
export async function setReasonActive(repo: Repo, id: string, active: boolean, userId: string): Promise<void> {
  await repo.update('adjustment_reason', id, { active: active ? 1 : 0 });
  await repo.audit(userId, active ? 'REASON_ENABLED' : 'REASON_DISABLED', 'adjustment_reason', id, null);
}

async function unitIdByName(repo: Repo, name: string, userId: string): Promise<string> {
  const found = (await listUnits(repo)).find((u) => sameName(u['name'], name));
  if (found) return String(found['id']);
  const def = UNIT_DEFS.find((d) => d.name === name) ?? { name, abbreviation: name.slice(0, 4).toLowerCase(), decimals: false };
  return String((await addUnit(repo, def.name, def.abbreviation, def.decimals, userId))['id']);
}

async function categoryIdByName(repo: Repo, name: string, userId: string): Promise<string> {
  const found = (await listCategories(repo)).find((c) => sameName(c['name'], name));
  return found ? String(found['id']) : String((await addCategory(repo, name, userId))['id']);
}

// ---------------------------------------------------------------- Catálogo del mercado cubano (un solo uso)

export async function marketLoaded(repo: Repo): Promise<boolean> {
  if (await repo.setting(SETTINGS.cubanMarket)) return true;
  const names = new Set(CUBAN_MARKET.map((i) => i.name.toLowerCase()));
  return (await repo.list('product', { deleted_at: null })).filter((p) => names.has(String(p['name']).trim().toLowerCase())).length >= 10;
}

/** El catálogo, con los que ya están en Productos marcados. */
export async function marketCatalog(repo: Repo) {
  const existing = new Set((await repo.list('product', { deleted_at: null })).map((p) => String(p['name']).trim().toLowerCase()));
  return { loaded: await marketLoaded(repo), items: CUBAN_MARKET.map((i) => ({ ...i, alreadyThere: existing.has(i.name.toLowerCase()) })) };
}

/** Carga los productos elegidos, sin precio ni costo (CubanMarket.load). Se usa una sola vez por negocio. */
export async function loadMarket(repo: Repo, names: string[], userId: string): Promise<number> {
  if (await marketLoaded(repo)) throw new DomainError('Los productos del mercado cubano ya se cargaron en este negocio');
  const wanted = new Set(names);
  const chosen: MarketItem[] = CUBAN_MARKET.filter((i) => wanted.has(i.name));
  const existing = new Set((await repo.list('product', { deleted_at: null })).map((p) => String(p['name']).trim().toLowerCase()));
  const minStock = Number((await repo.setting(SETTINGS.minStock)) ?? 0);
  let created = 0;
  for (const item of chosen) {
    if (existing.has(item.name.toLowerCase())) continue;
    await createProduct(repo, {
      name: item.name, categoryId: await categoryIdByName(repo, item.category, userId), unitId: await unitIdByName(repo, item.unit, userId),
      barcode: null, costCents: 0, priceCents: 0, minStockMilli: minStock, favorite: false, art: `art:${item.shape}:${item.color.toUpperCase()}`,
    }, userId);
    existing.add(item.name.toLowerCase());
    created++;
  }
  await repo.putSetting(SETTINGS.cubanMarket, String(nowMillis()));
  await repo.audit(userId, 'MARKET_CATALOG_LOADED', 'product', null, String(created));
  return created;
}

// ---------------------------------------------------------------- Importar desde Excel

export interface ImportItem {
  name: string;
  category?: string | null;
  costCents: number;
  priceCents: number;
}

/**
 * Importa productos leídos de un Excel (Categoría · Descripción · Costo · Precio de venta), como
 * ProductImport en las apps: cada fila es un producto con su costo y su precio, en su categoría (se crea
 * si falta) y con la unidad «Unidad», sin existencias. Los nombres repetidos en el Excel ya vienen
 * numerados; los que ya están en Productos no se repiten. Devuelve cuántos se crearon.
 */
export async function importProducts(repo: Repo, items: ImportItem[], userId: string): Promise<{ created: number; skipped: number }> {
  if (!Array.isArray(items) || !items.length) throw new DomainError('No hay productos para importar');
  const existing = new Set((await repo.list('product', { deleted_at: null })).map((p) => String(p['name']).trim().toLowerCase()));
  const unit = await unitIdByName(repo, 'Unidad', userId);
  const minStock = Number((await repo.setting(SETTINGS.minStock)) ?? 0);
  let created = 0;
  let skipped = 0;
  for (const it of items) {
    const name = String(it.name ?? '').replace(/\s+/g, ' ').trim();
    if (!name || existing.has(name.toLowerCase())) { skipped++; continue; }
    if (!(it.costCents >= 0) || !(it.priceCents >= 0)) throw new DomainError(`Revisa el costo y el precio de «${name}»`);
    await createProduct(repo, {
      name, categoryId: it.category?.trim() ? await categoryIdByName(repo, it.category.trim(), userId) : null, unitId: unit, barcode: null,
      costCents: Math.round(it.costCents), priceCents: Math.round(it.priceCents), minStockMilli: minStock, favorite: false, art: null,
    }, userId);
    existing.add(name.toLowerCase());
    created++;
  }
  await repo.audit(userId, 'PRODUCTS_IMPORTED', 'product', null, String(created));
  return { created, skipped };
}

// ---------------------------------------------------------------- Margen e historial del costo

export async function margins(repo: Repo) {
  const min = Number((await repo.setting(SETTINGS.minMargin)) ?? 0);
  const t = Number((await repo.setting(SETTINGS.targetMargin)) ?? 0);
  return { minMarginBp: min, targetMarginBp: t > 0 ? t : min };
}

/** Precio sugerido con el margen deseado, redondeado hacia arriba al peso entero. */
export async function suggestedPrice(repo: Repo, costCents: number): Promise<number> {
  const { targetMarginBp } = await margins(repo);
  const raw = costCents + Math.floor((costCents * targetMarginBp + 9_999) / 10_000);
  return Math.floor((raw + 99) / 100) * 100;
}

/** Productos cuyo precio deja menos margen que el mínimo (el costo subió y el precio no). */
export async function lowMargins(repo: Repo) {
  const { minMarginBp } = await margins(repo);
  if (minMarginBp <= 0) return [];
  const out: Row[] = [];
  for (const p of await listProducts(repo)) {
    const cost = Number(p['cost_cents']);
    if (Number(p['active']) !== 1 || cost <= 0) continue;
    const marginBp = Math.trunc(((Number(p['price_cents']) - cost) * 10_000) / cost);
    if (marginBp < minMarginBp) {
      out.push({ productId: p['id'], name: p['name'], unit: p['unit_abbr'], costCents: cost, priceCents: Number(p['price_cents']), marginBp, suggestedCents: await suggestedPrice(repo, cost) });
    }
  }
  return out.sort((a, b) => a['marginBp'] - b['marginBp']);
}

export async function costHistory(repo: Repo, productId: string, limit = 50) {
  const rows = await repo.sql(
    `SELECT c.*, d.type AS doc_type, d.number AS doc_number, d.origin_device AS doc_device, d.status AS doc_status,
            d.currency_code, d.exchange_rate_micro AS rate_micro, pa.name AS supplier_name,
            (SELECT l.foreign_cost_cents FROM "document_line" l WHERE l.business_id = c.business_id AND l.document_id = c.document_id AND l.product_id = c.product_id LIMIT 1) AS foreign_cost_cents
     FROM "cost_change" c
     LEFT JOIN "document" d ON d.business_id = c.business_id AND d.id = c.document_id
     LEFT JOIN "party" pa ON pa.business_id = d.business_id AND pa.id = d.party_id
     WHERE c.business_id = $1 AND c.product_id = $2 ORDER BY c.created_at DESC LIMIT $3`,
    [repo.businessId, productId, limit],
  );
  const out: Row[] = [];
  for (const c of rows) {
    out.push({
      at: c['created_at'],
      document: c['doc_type'] ? await documentNumber(repo, { type: c['doc_type'], number: c['doc_number'], origin_device: c['doc_device'] }) : null,
      cancelled: c['doc_status'] === 'CANCELLED', supplier: c['supplier_name'], qtyMilli: c['qty_milli'], purchaseCostCents: c['purchase_cost_cents'],
      costBeforeCents: c['cost_before_cents'], costAfterCents: c['cost_after_cents'], method: c['method'],
      currencyCode: c['currency_code'], rateMicro: c['rate_micro'], foreignCostCents: c['foreign_cost_cents'],
    });
  }
  return out;
}

// ---------------------------------------------------------------- Desagregación (cajas → sueltos)

export async function unbundleInfo(repo: Repo, boxId: string) {
  const box = await repo.one('product', boxId);
  if (!box || !box['unbundle_into_id'] || !box['unbundle_qty_milli']) return null;
  const loose = await repo.one('product', String(box['unbundle_into_id']));
  if (!loose) return null;
  const unit = async (id: unknown) => String((await repo.one('unit', String(id)))?.['abbreviation'] ?? '');
  return {
    boxId, boxName: String(box['name']), boxUnit: await unit(box['unit_id']), looseId: String(loose['id']), looseName: String(loose['name']),
    looseUnit: await unit(loose['unit_id']), unitsMilli: Number(box['unbundle_qty_milli']),
  };
}

/** Activa la desagregación de una caja; la primera vez crea el producto suelto (UnbundleService.enable). */
export async function enableUnbundle(repo: Repo, boxId: string, unitsMilli: number, userId: string): Promise<string> {
  if (unitsMilli < 2 * QTY_ONE) throw new DomainError('Indica cuántas unidades trae (al menos 2)');
  const box = await repo.one('product', boxId);
  if (!box || !live(box)) throw new DomainError('El producto no existe');
  let looseId = box['unbundle_into_id'] && (await repo.one('product', String(box['unbundle_into_id']))) ? String(box['unbundle_into_id']) : null;
  if (!looseId) {
    const unit = await unitIdByName(repo, 'Unidad', userId);
    const base = String(box['name']).replace(/\s*\((caja|cartón|paquete)[^)]*\)/i, '').trim();
    const boxUnit = String((await repo.one('unit', String(box['unit_id'])))?.['abbreviation'] ?? '');
    let name = `${base} (suelto)`;
    if ((await repo.list('product', { deleted_at: null })).some((p) => sameName(p['name'], name))) name = `${base} (suelto, ${unitsMilli / QTY_ONE} por ${boxUnit})`;
    const loose = await createProduct(repo, {
      name, categoryId: box['category_id'], unitId: unit, barcode: null, costCents: Math.trunc((Number(box['cost_cents']) * QTY_ONE) / unitsMilli),
      priceCents: 0, minStockMilli: 0, favorite: false, art: box['image_path'],
    }, userId);
    looseId = String(loose['id']);
  }
  await repo.update('product', boxId, { unbundle_into_id: looseId, unbundle_qty_milli: unitsMilli });
  await repo.audit(userId, 'UNBUNDLE_ENABLED', 'product', boxId, String(unitsMilli / QTY_ONE));
  return looseId;
}

export async function disableUnbundle(repo: Repo, boxId: string, userId: string): Promise<void> {
  await repo.update('product', boxId, { unbundle_into_id: null, unbundle_qty_milli: null });
  await repo.audit(userId, 'UNBUNDLE_DISABLED', 'product', boxId, null);
}

// ---------------------------------------------------------------- Ajustes del almacén y del negocio

export async function settings(repo: Repo) {
  const g = (k: string) => repo.setting(k);
  const prefixes: Record<string, string> = {};
  for (const t of Object.keys(DOC_TYPES)) prefixes[t] = (await g(SETTINGS.prefix + t)) ?? DOC_TYPES[t].prefix;
  return {
    allowNegativeStock: (await g(SETTINGS.negativeStock)) === '1',
    defaultMinStockMilli: Number((await g(SETTINGS.minStock)) ?? 0),
    transferRequiresConfirmation: (await g(SETTINGS.transferConfirm)) === '1',
    costingMethod: (await g(SETTINGS.costing)) === 'LAST' ? 'LAST' : 'AVERAGE',
    ...(await margins(repo)),
    transferSurchargeBp: Number((await g(SETTINGS.surcharge)) ?? 0),
    prefixes,
  };
}

export interface SettingsPatch {
  allowNegativeStock?: boolean;
  defaultMinStockMilli?: number;
  transferRequiresConfirmation?: boolean;
  costingMethod?: 'AVERAGE' | 'LAST';
  minMarginBp?: number;
  targetMarginBp?: number;
  transferSurchargeBp?: number;
  prefixes?: Record<string, string>;
}

export async function updateSettings(repo: Repo, patch: SettingsPatch, userId: string) {
  if (patch.allowNegativeStock !== undefined) await putSetting(repo, SETTINGS.negativeStock, patch.allowNegativeStock ? '1' : '0', userId);
  if (patch.defaultMinStockMilli !== undefined) {
    if (patch.defaultMinStockMilli < 0) throw new DomainError('El mínimo no puede ser negativo');
    await putSetting(repo, SETTINGS.minStock, String(patch.defaultMinStockMilli), userId);
  }
  if (patch.transferRequiresConfirmation !== undefined) await putSetting(repo, SETTINGS.transferConfirm, patch.transferRequiresConfirmation ? '1' : '0', userId);
  if (patch.costingMethod) await putSetting(repo, SETTINGS.costing, patch.costingMethod, userId);
  if (patch.minMarginBp !== undefined || patch.targetMarginBp !== undefined) {
    const cur = await margins(repo);
    const min = patch.minMarginBp ?? cur.minMarginBp;
    const target = patch.targetMarginBp ?? cur.targetMarginBp;
    if (min < 0 || min > 100_000 || target < 0 || target > 100_000) throw new DomainError('El margen debe estar entre 0 y 1000 %');
    if (target >= 1 && target < min) throw new DomainError('El margen del precio sugerido no puede ser menor que el mínimo');
    await putSetting(repo, SETTINGS.minMargin, String(min), userId);
    await putSetting(repo, SETTINGS.targetMargin, String(target), userId);
  }
  if (patch.transferSurchargeBp !== undefined) {
    if (patch.transferSurchargeBp < 0 || patch.transferSurchargeBp > 10_000) throw new DomainError('El recargo debe estar entre 0 y 100 %');
    await repo.putSetting(SETTINGS.surcharge, String(patch.transferSurchargeBp));
    await repo.audit(userId, 'TRANSFER_SURCHARGE_SET', 'setting', SETTINGS.surcharge, String(patch.transferSurchargeBp));
  }
  if (patch.prefixes) {
    const current = (await settings(repo)).prefixes;
    for (const [type, raw] of Object.entries(patch.prefixes)) {
      const p = raw.trim().toUpperCase();
      if (!/^[A-Z0-9]{1,5}$/.test(p)) throw new DomainError('El prefijo debe tener de 1 a 5 letras o números');
      if (Object.entries(current).some(([t, v]) => t !== type && v === p)) throw new DomainError(`El prefijo ${p} ya lo usa otro documento`);
      await putSetting(repo, SETTINGS.prefix + type, p, userId);
      current[type] = p;
    }
  }
  return settings(repo);
}
